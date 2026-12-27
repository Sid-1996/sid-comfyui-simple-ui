"""只讀提交前審查門禁（Sid-simple-ui）。

不做任何寫入、不啟動或停止服務、不連外部網路、不碰使用者資料。
用途：把《docs/code-review-standard.md》中可自動判定的項目落地，
並對需要人工確認的項目給出明確提示。

用法：
    python devtools/review_gate.py
    python devtools/review_gate.py --strict     # WARN 也視為失敗（可选接入 CI）
    python devtools/review_gate.py --json       # 機器可讀輸出
"""

from __future__ import annotations

import argparse
import json
import re
import subprocess
import sys
from pathlib import Path

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")

ROOT = Path(__file__).resolve().parent.parent
DOCS = ROOT / "docs"
DEVTOOLS = ROOT / "devtools"

JS_FILES = [
    "app.js", "tags.js", "dict.js", "prompt_core.js", "tag_categories.js",
    "tag_semantics.js", "lora_migration.js", "lora_core.js", "civitai_core.js",
    "category_apply_core.js", "smart_swap_core.js", "conflict_action_core.js",
    "conflict_notice.js", "history_detail_core.js",
]
PY_FILES = ["server.py", "history_db.py", "comfy_lora_paths.py", "ui_panel.pyw", "devtools/doctor.py"]

RESULTS: list[dict] = []


def add(level: str, code: str, title: str, detail: str = "") -> None:
    RESULTS.append({"level": level, "code": code, "title": title, "detail": detail})


def read(path: Path) -> str:
    try:
        return path.read_text(encoding="utf-8", errors="replace")
    except OSError:
        return ""


def git(*args: str) -> str:
    try:
        p = subprocess.run(
            ["git", *args], cwd=ROOT, capture_output=True, text=True,
            encoding="utf-8", errors="replace", timeout=20, check=False,
        )
        return p.stdout if p.returncode == 0 else ""
    except (OSError, subprocess.SubprocessError):
        return ""


def check_syntax() -> None:
    """JS 用 node --check；Python 在記憶體 compile，不寫 __pycache__。"""
    try:
        node = subprocess.run(["node", "--version"], capture_output=True, check=False)
        has_node = node.returncode == 0
    except OSError:
        has_node = False

    bad_js = []
    if has_node:
        for name in JS_FILES:
            p = ROOT / name
            if not p.exists():
                bad_js.append(f"{name}: 檔案缺失")
                continue
            r = subprocess.run(["node", "--check", str(p)], capture_output=True, text=True,
                               encoding="utf-8", errors="replace", check=False)
            if r.returncode != 0:
                bad_js.append(f"{name}: {r.stderr.strip().splitlines()[0] if r.stderr.strip() else '語法錯誤'}")
    bad_py = []
    for name in PY_FILES:
        p = ROOT / name
        if not p.exists():
            bad_py.append(f"{name}: 檔案缺失")
            continue
        try:
            compile(read(p), str(p), "exec")
        except SyntaxError as e:
            bad_py.append(f"{name}:{e.lineno}: {e.msg}")

    if bad_js or bad_py:
        add("FAIL", "SYNTAX", "語法檢查未通過", "；".join(bad_js + bad_py))
    elif not has_node:
        add("WARN", "SYNTAX", "找不到 node，略過 JS 語法檢查", "Python 語法已通過；請在有 Node 的環境補跑 node --check")
    else:
        add("PASS", "SYNTAX", f"語法檢查通過（{len(JS_FILES)} JS + {len(PY_FILES)} Python）")


def ci_registered_tests() -> tuple[set[str], set[str]]:
    ci = read(ROOT / ".github" / "workflows" / "ci.yml")
    return (
        set(re.findall(r"node devtools/([A-Za-z0-9_.-]+_test\.mjs)", ci)),
        set(re.findall(r"python devtools/((?:.*_test|test_.*)\.py)", ci)),
    )


def check_ci_registration() -> None:
    reg_mjs, reg_py = ci_registered_tests()
    actual_mjs = {p.name for p in DEVTOOLS.glob("*_test.mjs")}
    actual_py = {p.name for p in DEVTOOLS.glob("*_test.py")} | {p.name for p in DEVTOOLS.glob("test_*.py")}

    miss_mjs = sorted(actual_mjs - reg_mjs)
    miss_py = sorted(actual_py - reg_py)
    stale_mjs = sorted(reg_mjs - actual_mjs)
    stale_py = sorted(reg_py - actual_py)

    if stale_mjs or stale_py:
        add("FAIL", "CI_REG", "CI 參照了不存在的測試檔",
            "；".join(stale_mjs + stale_py))

    # 未登記的測試：若原始碼完全不碰瀏覽器／服務／外部網路，極可能是漏登記的純 Node 測試
    external = re.compile(
        r"cdp_lib|headless|Chrome|launch\(|subprocess|http\.server|"
        r"startServer|fetch\(|WebSocket|WD14|TEMP|localhost|127\.0\.0\.1|7860|8188",
        re.I,
    )
    offline_missing = []
    external_missing = []
    for name in miss_mjs:
        body = read(DEVTOOLS / name)
        (external_missing if external.search(body) else offline_missing).append(name)

    if offline_missing:
        add("WARN", "CI_REG", f"{len(offline_missing)} 個純 Node 測試未登記到 ci.yml（可能默默失效）",
            ", ".join(offline_missing))
    if external_missing:
        add("INFO", "CI_REG", f"{len(external_missing)} 個需瀏覽器／服務的測試未進入 CI（預期，見 devtools/README.md）",
            ", ".join(external_missing))

    pure_py_missing = []
    for name in miss_py:
        body = read(DEVTOOLS / name)
        if not external.search(body) and "import server" not in body:
            pure_py_missing.append(name)
    if pure_py_missing:
        add("INFO", "CI_REG", "未登記的 Python 測試（請人工確認是否應進 CI）", ", ".join(pure_py_missing))

    if not miss_mjs and not miss_py and not stale_mjs and not stale_py:
        add("PASS", "CI_REG", "CI 測試清單與 devtools 一致")
    elif not offline_missing and not stale_mjs and not stale_py:
        add("PASS", "CI_REG", f"CI 登記正常（Node {len(reg_mjs)} / Python {len(reg_py)}）")


def check_script_order() -> None:
    html = read(ROOT / "index.html")
    scripts = re.findall(r'<script\s+src="/([^"]+\.js)"', html)
    agents = read(ROOT / "AGENTS.md")
    m = re.search(r"index\.html` 的實際 `<script>` 順序.*?```\s*([^`]+?)```", agents, re.S)
    declared = []
    if m:
        block = m.group(1).strip().replace("\n", " ")
        parts = re.split(r"→", block)
        declared = [p.strip() for p in parts if p.strip().endswith(".js")]

    problems = []
    if not scripts:
        problems.append("index.html 找不到 <script src>")
    if declared and scripts != declared:
        problems.append(f"順序與 AGENTS.md §2 不一致：index.html={scripts}；AGENTS.md={declared}")
    if "dict.js" in scripts and "tags.js" in scripts and scripts.index("dict.js") > scripts.index("tags.js"):
        problems.append("dict.js 不得排在 tags.js 之後")
    if "prompt_core.js" in scripts and "tags.js" in scripts and scripts.index("prompt_core.js") > scripts.index("tags.js"):
        problems.append("prompt_core.js 不得排在 tags.js 之後")
    if scripts and scripts[-1] != "app.js":
        problems.append("app.js 必須最後載入")

    if problems:
        add("FAIL", "SCRIPT_ORDER", "前端模組載入順序有誤", "；".join(problems))
    else:
        add("PASS", "SCRIPT_ORDER", f"載入順序符合相依約束（{len(scripts)} 個模組）且與 AGENTS.md 同步")


def check_slice_markers() -> None:
    app = read(ROOT / "app.js")
    marker = re.compile(r"/\* (?:====|─+) ([A-Z0-9_]+)_(START|END)")
    found = marker.findall(app)
    starts = {n for n, kind in found if kind == "START"}
    ends = {n for n, kind in found if kind == "END"}
    # AGENTS.md §3：CATEGORY_APPLY_PLANNER_START 刻意只保留開頭作為區段界線
    intentional_start_only = {"CATEGORY_APPLY_PLANNER"}
    problems = []
    extra_start = sorted(starts - ends - intentional_start_only)
    extra_end = sorted(ends - starts)
    if extra_start or extra_end:
        problems.append(f"START/END 不成對：多出 START={extra_start}；多出 END={extra_end}")

    referenced = set()
    for p in DEVTOOLS.glob("*_test.mjs"):
        referenced.update(re.findall(r"([A-Z0-9_]+)_START", read(p)))
    missing = sorted(referenced - starts)
    if missing:
        problems.append(f"devtools 测试仍引用已消失的切片标记：{', '.join(missing)}")

    if problems:
        add("FAIL", "SLICE", "app.js 切片标记或测试引用不一致", "；".join(problems))
    else:
        add("PASS", "SLICE", f"app.js 切片标记成对且测试引用有效（{len(starts)} 组）")


def check_doctor() -> None:
    script = DEVTOOLS / "doctor.py"
    if not script.exists():
        add("WARN", "DOCTOR", "找不到 devtools/doctor.py")
        return
    try:
        p = subprocess.run(
            [sys.executable, str(script), "--no-network"], cwd=ROOT,
            capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=60, check=False,
        )
    except (OSError, subprocess.SubprocessError) as e:
        add("WARN", "DOCTOR", f"無法執行 doctor.py：{e}")
        return
    summary = next((ln.strip() for ln in p.stdout.splitlines() if "總結：" in ln), "")
    if p.returncode != 0:
        add("FAIL", "DOCTOR", "doctor.py --no-network 未通過（文件一致性擋下）", summary or p.stdout[-400:])
    else:
        add("PASS", "DOCTOR", "doctor.py --no-network 通過", summary)


def changed_files() -> list[str]:
    out = git("status", "--porcelain", "--untracked-files=normal")
    files = []
    for line in out.splitlines():
        if len(line) < 4:
            continue
        path = line[3:].strip()
        if " -> " in path:
            path = path.split(" -> ")[-1]
        files.append(path.strip('"'))
    return files


def added_diff_lines() -> list[tuple[str, str]]:
    """回傳 (檔案, 新增行) 清單；只掃工作區與暫存區的新增內容，不掃歷史檔案。"""
    rows: list[tuple[str, str]] = []
    for cmd in (("diff", "--unified=0", "HEAD"), ("diff", "--cached", "--unified=0")):
        text = git(*cmd)
        path = ""
        for line in text.splitlines():
            if line.startswith("+++ b/"):
                path = line[6:]
            elif line.startswith("+") and not line.startswith("+++") and path:
                rows.append((path, line[1:]))
    untracked = git("ls-files", "--others", "--exclude-standard")
    for path in untracked.splitlines():
        p = ROOT / path.strip('"')
        if p.is_file() and p.stat().st_size < 2_000_000:
            for line in read(p).splitlines():
                rows.append((path.strip('"'), line))
    return rows


def check_privacy(changed: list[str]) -> None:
    """敏感資訊／個人路徑提示（只掃新增行；不替代人工審查）。"""
    secret = re.compile(
        r"sk-[A-Za-z0-9_-]{20,}|BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY|"
        r"(?:api[_-]?key|token|password)\s*[:=]\s*['\"][^'\"]{16,}['\"]",
        re.I,
    )
    fake = re.compile(r"fake|dummy|test|mock|placeholder|xxxx|example|sample|1234|your[_-]", re.I)
    local_path = re.compile(r"[A-Za-z]:\\(?:Users\\[^\\\s\"']+|ComfyUI\\|tmp\\)")

    secrets_found = []
    paths_found = []
    for path, line in added_diff_lines():
        if secret.search(line) and not fake.search(line):
            secrets_found.append(f"{path}: {line.strip()[:120]}")
        if local_path.search(line):
            paths_found.append(f"{path}: {line.strip()[:120]}")

    if secrets_found:
        add("FAIL", "PRIVACY", "新增內容疑似包含真實憑證或私鑰", "；".join(secrets_found[:5]))
    elif paths_found:
        add("WARN", "PRIVACY", "新增內容含開發者本機絕對路徑，請確認是否可公開", "；".join(paths_found[:5]))
    else:
        add("PASS", "PRIVACY", "新增內容未發現疑似憑證或本機絕對路徑")


def check_sync_hints(changed: list[str]) -> None:
    """依變更檔案類型給出文件／測試同步提示，不判定失敗。"""
    hints = []
    joined = "\n".join(changed)
    if "index.html" in changed:
        hints.append("index.html：確認 <script> 順序與 AGENTS.md §2/§4、agent-quickstart.md §6 同步")
    if "app.js" in changed:
        hints.append("app.js：確認 *_START/*_END 切片標記與 AGENTS.md §3 同步")
    if "server.py" in changed:
        hints.append("server.py：確認路由表／同源守衛與 AGENTS.md §5、agent-quickstart.md §6 同步")
    if re.search(r"devtools/.*_test\.(mjs|py)$", joined, re.M):
        hints.append("新增測試：確認已加入 .github/workflows/ci.yml 與 devtools/README.md")
    if re.search(r"(?:^|/)docs/.*\.md$|AGENTS\.md$|PULL_REQUEST_TEMPLATE\.md$", joined, re.M):
        hints.append("文件變更：以現行程式碼為準，確認記載的檔名／順序／路由／測試數字仍正確")

    if hints:
        add("INFO", "SYNC", "依變更範圍的人工同步檢查", "；".join(hints))
    else:
        add("INFO", "SYNC", "無額外同步提示")


def main() -> int:
    ap = argparse.ArgumentParser(description="只讀提交前審查門禁")
    ap.add_argument("--json", action="store_true", help="輸出 JSON")
    ap.add_argument("--strict", action="store_true", help="WARN 也視為失敗")
    args = ap.parse_args()

    check_syntax()
    check_ci_registration()
    check_script_order()
    check_slice_markers()
    check_doctor()
    changed = changed_files()
    check_privacy(changed)
    check_sync_hints(changed)

    counts = {k: sum(1 for r in RESULTS if r["level"] == k) for k in ("FAIL", "WARN", "INFO", "PASS")}
    failed = counts["FAIL"] > 0 or (args.strict and counts["WARN"] > 0)

    if args.json:
        print(json.dumps({"results": RESULTS, "counts": counts, "changed_files": changed,
                          "ok": not failed}, ensure_ascii=False, indent=2))
    else:
        print("=== Sid-simple-ui 只讀審查門禁 ===")
        for r in RESULTS:
            line = f"[{r['level']}] {r['code']} — {r['title']}"
            print(line)
            if r["detail"]:
                print(f"    {r['detail']}")
        print(f"總結：PASS {counts['PASS']} · WARN {counts['WARN']} · INFO {counts['INFO']} · FAIL {counts['FAIL']}")
        print("判據：docs/code-review-standard.md；流程：docs/code-review-process.md")
    return 1 if failed else 0


if __name__ == "__main__":
    raise SystemExit(main())
