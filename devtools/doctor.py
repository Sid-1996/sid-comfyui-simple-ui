#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""doctor.py — Sid-simple-ui 環境自我檢查（唯讀）。

這個腳本只「讀取」環境狀態，用來回答一句話：這套一頁式生圖工作流
在這台機器上現在能不能跑？

唯讀保證（請勿破壞）：
  * 不啟動、不停止任何服務（含 ComfyUI 與 server.py）
  * 不新增、不修改、不刪除任何檔案或設定
  * 不安裝、不升級任何相依套件
  * 對 ComfyUI 只送出唯讀 GET（/system_stats、/object_info/...、/models/loras）
  * 不碰瀏覽器、不讀寫 localStorage

用法：
  python devtools/doctor.py
  python devtools/doctor.py --comfy-url http://127.0.0.1:8189 --ui-port 7861
  python devtools/doctor.py --no-network      # 只做本機檔案與文件檢查（CI 用）
  python devtools/doctor.py --json

結束碼：0 表示環境檢查完成；只有「文件一致性」檢查失敗時才回 1，
讓 CI 能擋住文件寫到程式碼之後就失效的情況。
"""

import argparse
import json
import os
import re
import shutil
import socket
import sys
import urllib.error
import urllib.request
from datetime import datetime

REPO_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

OK = "正常"
WARN = "需要注意"
INFO = "不影響"

# 前端真正會寫入的 localStorage 鍵（瀏覽器端注意事項用）
LS_KEYS_HINT = [
    ("sel", "已選標籤（含權重）", "不可改格式"),
    ("combos", "使用者儲存的標籤組合", "不可改格式"),
    ("adult", "成人標籤開關（1 / 0）", "不可改格式"),
    ("showEn", "顯示英文標籤開關（1 / 0）", "不可改格式"),
    ("ui.extra", "補充描述純文字", "不可改格式"),
    ("ui.settings", "偏好設定（checkpoint、尺寸、張數、種子等）", "格式需相容"),
    ("ui.gallery", "瀏覽器端歷史快取", "可重建"),
    ("ui.learnedTags", "常用標籤學習", "格式需相容"),
    ("ui.loras", "LoRA 狀態（v2）", "格式需相容"),
    ("ui.tagStats", "個人標籤統計快照", "可重建"),
    ("ui.tagStats.evt.*", "統計事件列", "唯一真相來源"),
    ("ui.tagStats.fav.*", "收藏紀錄", "唯一真相來源"),
]

# 核心程式檔：缺任何一個，介面就無法正常運作
CORE_FILES = [
    "index.html", "app.css", "app.js", "tags.js", "dict.js", "prompt_core.js",
    "tag_categories.js", "tag_semantics.js", "lora_migration.js", "lora_core.js", "civitai_core.js", "category_apply_core.js",
    "smart_swap_core.js", "conflict_action_core.js", "conflict_notice.js", "history_detail_core.js",
    "server.py", "history_db.py", "comfy_lora_paths.py",
    "r18.json",
]

# assets/ 底下的介面素材：缺了會讓分類圖示或吉祥物破圖
ASSET_FILES = [
    "bg-pattern.webp", "mascot-idle.webp", "mascot-happy.webp",
    "stage-empty.webp", "stage-loading.webp",
    "cat-style.webp", "cat-scene.webp", "cat-pose.webp", "cat-person.webp",
    "cat-hair.webp", "cat-face.webp", "cat-common.webp", "cat-clothes.webp",
    "cat-camera.webp", "cat-accessory.webp",
]

# 只存在於使用者機器上、不在 Repo 裡的檔名（文件提到不算失效）
RUNTIME_ONLY_FILES = {
    "output_dir.txt", "history.sqlite3", "lora_settings.json",
    "civitai_suggestions.json", "civitai_key.bin",
}

QUICKSTART = os.path.join("docs", "agent-quickstart.md")


def _safe(fn, default=None):
    try:
        return fn()
    except Exception:
        return default


def _read_text(path):
    def _r():
        with open(path, "r", encoding="utf-8") as fh:
            return fh.read()
    return _safe(_r, "")


def _http_get_json(url, timeout):
    """唯讀 GET；回傳 (ok, payload)。"""
    try:
        req = urllib.request.Request(url, headers={"User-Agent": "SidSimpleUI-doctor/1.0"})
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            raw = resp.read(2 * 1024 * 1024)
            return True, json.loads(raw.decode("utf-8", "replace"))
    except urllib.error.HTTPError as exc:
        return False, "HTTP %s" % exc.code
    except Exception as exc:
        return False, str(exc)


def _port_in_use(host, port, timeout=0.6):
    try:
        with socket.create_connection((host, port), timeout=timeout):
            return True
    except Exception:
        return False


def _split_host_port(url, default_host, default_port):
    m = re.match(r"^([a-zA-Z]+)://([^:/]+)(?::(\d+))?", (url or "").strip())
    if not m:
        return default_host, default_port, ""
    scheme, host, port = m.group(1), m.group(2), m.group(3)
    return host, int(port) if port else default_port, scheme


def check_python():
    v = sys.version_info
    txt = "%d.%d.%d" % (v.major, v.minor, v.micro)
    if (v.major, v.minor) >= (3, 10):
        return OK, ["目前版本：Python %s" % txt, "需求：3.10 以上（server.py 只用標準庫）"]
    return WARN, ["目前版本：Python %s" % txt, "需求：3.10 以上，請升級後再執行 python server.py"]


def check_repo_files():
    missing = [n for n in CORE_FILES if not os.path.isfile(os.path.join(REPO_ROOT, n))]
    missing_assets = [n for n in ASSET_FILES
                       if not os.path.isfile(os.path.join(REPO_ROOT, "assets", n))]
    lines = ["核心程式檔：%d 個（缺任何一個都會讓介面缺功能）" % len(CORE_FILES),
             "介面素材 assets/*.webp：%d 個（缺了分類圖示或吉祥物會破圖）" % len(ASSET_FILES)]
    if missing:
        lines.append("缺少程式檔：%s" % "、".join(missing))
    if missing_assets:
        lines.append("缺少素材：%s" % "、".join(missing_assets))
        lines.append("素材可用 git 重新取得；不要自己畫替代圖")
    if missing or missing_assets:
        lines.append("專案路徑：%s" % REPO_ROOT)
        return WARN, lines
    lines.append("全部齊全")
    lines.append("專案路徑：%s" % REPO_ROOT)
    return OK, lines


def check_comfy(url, timeout, network=True):
    host, port, scheme = _split_host_port(url, "127.0.0.1", 8188)
    lines = ["檢查位址：%s" % url]
    if not network:
        lines.append("已指定 --no-network，略過對 ComfyUI 的連線檢查")
        return INFO, lines
    if host not in ("127.0.0.1", "localhost"):
        lines.append("COMFY_URL 只接受本機 127.0.0.1 或 localhost，目前是 %s" % host)
        lines.append("請改成 http://127.0.0.1:<port>，否則 server.py 會拒絕啟動")
        return WARN, lines
    if not re.search(r":\d+", url or ""):
        lines.append("COMFY_URL 必須明確指定 port（例：http://127.0.0.1:8188）")
        return WARN, lines

    ok, payload = _http_get_json(url.rstrip("/") + "/system_stats", timeout)
    if not ok:
        lines.append("連不到 ComfyUI（%s）" % payload)
        lines.append("請先自己啟動 ComfyUI；本介面不會自動啟動它")
        return WARN, lines

    lines.append("ComfyUI 有回應（%s/system_stats）" % url.rstrip("/"))
    if isinstance(payload, dict):
        dev = payload.get("devices") or []
        if dev and isinstance(dev[0], dict):
            lines.append("裝置：%s" % dev[0].get("name", ""))

    ok2, ckpts = _http_get_json(url.rstrip("/") + "/object_info/CheckpointLoaderSimple", timeout)
    opts = []
    if ok2 and isinstance(ckpts, dict):
        try:
            node = ckpts.get("CheckpointLoaderSimple") or {}
            required = (node.get("input") or {}).get("required") or {}
            for value in required.values():
                if isinstance(value, list) and value and isinstance(value[0], list):
                    opts = [str(x) for x in value[0]]
                    break
        except Exception:
            opts = []
    if opts:
        lines.append("可用 Checkpoint：%d 個（生圖前要在右欄選一個）" % len(opts))
    elif ok2:
        lines.append("ComfyUI 有回應，但讀不到任何 Checkpoint")
        lines.append("把 .safetensors 模型放進 ComfyUI 的 models/checkpoints，再重啟 ComfyUI，右欄才會有模型可選")
        return WARN, lines
    else:
        lines.append("讀不到 Checkpoint 清單（%s）" % ckpts)

    ok3, loras = _http_get_json(url.rstrip("/") + "/models/loras", timeout)
    if ok3:
        try:
            n = len(loras) if isinstance(loras, list) else 0
        except Exception:
            n = 0
        if n:
            lines.append("可用 LoRA：%d 個（LoRA 功能需要先自己裝進 ComfyUI）" % n)
        else:
            lines.append("現在沒有 LoRA：LoRA 選單會是空的")
            lines.append("一般生圖不受影響；要用 LoRA 再把模型放進 ComfyUI 的 models/loras")
    else:
        lines.append("讀不到 LoRA 清單（%s）" % loras)
    return OK, lines


def check_ui_port(port, timeout):
    lines = ["檢查埠號：%d" % port]
    if not _port_in_use("127.0.0.1", port):
        lines.append("沒有人在聽，這個埠號可以直接用")
        lines.append("啟動後請開 http://127.0.0.1:%d" % port)
        return OK, lines

    lines.append("這個埠號已經有人在聽")
    ok, payload = _http_get_json("http://127.0.0.1:%d/api/status" % port, timeout)
    if ok and isinstance(payload, dict) and "comfy" in payload:
        lines.append("看起來已經有一個 Sid-simple-ui 在跑")
        lines.append("直接開 http://127.0.0.1:%d 即可；不必再啟動第二個" % port)
        return WARN, lines
    lines.append("但它回應的不是 Sid-simple-ui，7860 被其他程式占用了")
    lines.append("請設定 SIMPLE_UI_PORT（例如 7861）再啟動 server.py")
    return WARN, lines


def check_data_dir():
    base = (os.environ.get("LOCALAPPDATA") or os.environ.get("APPDATA") or
            os.path.gettempdir())
    data_dir = os.path.join(base, "SidSimpleUI")
    lines = ["資料根目錄：%s" % data_dir]
    if os.name != "nt":
        lines.append("目前不是 Windows：資料位置改用 APPDATA 或系統暫存目錄")
    if os.path.isdir(data_dir):
        writable = _safe(lambda: os.access(data_dir, os.W_OK), False)
        if writable:
            lines.append("目錄存在且可寫（歷史資料庫、日誌、LoRA 設定會放在這裡）")
            return OK, lines
        lines.append("目錄存在但無法寫入，server.py 會寫不了歷史與日誌")
        lines.append("請檢查資料夾權限，或改用其他使用者帳戶／設定 LOCALAPPDATA")
        return WARN, lines
    parent = os.path.dirname(data_dir)
    if os.path.isdir(parent) and _safe(lambda: os.access(parent, os.W_OK), False):
        lines.append("目錄還沒建立，但上層資料夾可寫")
        lines.append("第一次啟動 server.py 時會自動建立，不影響使用")
        return INFO, lines
    lines.append("上層資料夾不可寫或不存在，server.py 可能寫不了資料")
    lines.append("請確認 LOCALAPPDATA 可寫")
    return WARN, lines


def check_output_dir():
    env_dir = (os.environ.get("COMFY_OUTPUT_DIR") or "").strip()
    base = (os.environ.get("LOCALAPPDATA") or os.environ.get("APPDATA") or
            os.path.gettempdir())
    saved_file = os.path.join(base, "SidSimpleUI", "output_dir.txt")
    saved = ""
    if os.path.isfile(saved_file):
        saved = _read_text(saved_file).strip()
    lines = []
    if env_dir:
        lines.append("環境變數 COMFY_OUTPUT_DIR：%s" % env_dir)
    if saved:
        lines.append("介面保存的輸出資料夾：%s" % saved)
    if not env_dir and not saved:
        lines.append("尚未設定 ComfyUI 輸出資料夾")
        lines.append("只有要用「刪圖」或「開啟圖片資料夾」時才需要；基本生圖不受影響")
        return INFO, lines
    lines.append("輸出資料夾已設定，刪圖與開資料夾功能可用")
    return OK, lines


def check_localstorage():
    lines = ["本專案把設定與歷史放在瀏覽器 localStorage，常用鍵如下："]
    for key, desc, note in LS_KEYS_HINT:
        lines.append("  - %s：%s（%s）" % (key, desc, note))
    lines.append("")
    lines.append("要注意的三件事：")
    lines.append("  1. 清除網站資料／換瀏覽器，歷史與偏好會消失（歷史另有伺服器端資料庫可重建）")
    lines.append("  2. 一定要開在同源的 http://127.0.0.1:<port>，換 host 會看到另一份空白資料")
    lines.append("  3. 驗收測試請用獨立瀏覽器 profile，不要動使用者的瀏覽器資料")
    return INFO, lines


def check_optional():
    lines = []
    wd14 = [k for k in ("WD14_PY", "WD14_WORKER", "WD14_VIT_PY", "WD14_VIT_WORKER")
            if os.environ.get(k)]
    if wd14:
        lines.append("WD14 反推環境變數已設定：%s" % "、".join(wd14))
    else:
        lines.append("沒有設定 WD14 環境變數：圖片反推功能會顯示尚未安裝")
        lines.append("基本生圖完全不受影響，可以先忽略")
    lines.append("Civitai 個人 API Key 是選用的；不設定也能生圖、瀏覽公開模型")
    return INFO, lines


def check_node():
    found = shutil.which("node")
    if not found:
        return INFO, ["沒有找到 node：只影響 devtools 的 JavaScript 測試，基本生圖不需要 Node.js"]
    return OK, ["找到 node：%s（可跑 devtools 的 .mjs 測試）" % found]


def check_doc_consistency():
    """文件與程式碼是否还对得上：檔名、環境變數。"""
    doc_path = os.path.join(REPO_ROOT, QUICKSTART)
    lines = ["檢查對象：%s" % QUICKSTART.replace(os.sep, "/")]
    if not os.path.isfile(doc_path):
        return WARN, lines + ["找不到這份上手文件，請確認 quickstart 沒有被改名或刪掉"]

    text = _read_text(doc_path)
    if not text:
        return WARN, lines + ["讀不到 quickstart 內容（可能是空檔或編碼問題）"]

    problems = []

    # 1) 文件提到的檔名是否真的存在
    doc_dir = os.path.dirname(doc_path)
    missing_files = []
    for tok in re.findall(r"`([^`]+)`", text):
        tok = tok.strip()
        if "\n" in tok:
            continue
        if not tok or tok in RUNTIME_ONLY_FILES:
            continue
        if not re.fullmatch(r"[\w\-./]+\.(js|py|md|json|yml|css|html|webp|ps1|pyw|txt|sqlite3)", tok):
            continue
        if tok.startswith(".."):
            path = os.path.normpath(os.path.join(doc_dir, tok))
        elif "/" in tok or "\\" in tok:
            path = os.path.join(REPO_ROOT, tok.replace("\\", "/"))
        else:
            path = os.path.join(REPO_ROOT, tok)
        if not os.path.exists(path):
            missing_files.append(tok)
    if missing_files:
        problems.append("quickstart 提到但倉庫裡找不到的檔案：%s" % "、".join(sorted(set(missing_files))))

    # 2) server.py 支援的環境變數是否都在文件裡說明
    server_text = _read_text(os.path.join(REPO_ROOT, "server.py"))
    env_vars = sorted(set(re.findall(r"os\.environ\.get\(\s*\"([A-Z][A-Z0-9_]*)\"", server_text)))
    undocumented = [name for name in env_vars
                    if not re.search(r"\b" + re.escape(name) + r"\b", text)]
    if undocumented:
        problems.append("server.py 支援但 quickstart 沒有說明的環境變數：%s" % "、".join(undocumented))

    # 3) 文件提到的環境變數是否真的存在於 server.py
    doc_envs = sorted(set(re.findall(r"\b([A-Z][A-Z0-9_]{3,})\b", text)))
    bogus = [name for name in doc_envs
             if "_" in name and name not in env_vars and name not in server_text]
    if bogus:
        problems.append("quickstart 提到但 server.py 沒有的環境變數：%s" % "、".join(bogus))

    # 4) 授權檔必須存在
    if not os.path.isfile(os.path.join(REPO_ROOT, "LICENSE")):
        problems.append("找不到 LICENSE 檔")

    if problems:
        return WARN, lines + problems + ["請同步修正 quickstart 或程式碼，別讓文件寫到後來失效"]
    lines.append("quickstart 提到的檔名與環境變數都能在倉庫核對到")
    lines.append("server.py 支援的環境變數：%d 個，文件都有說明" % len(env_vars))
    return OK, lines


CHECKS_WITH_NETWORK = ("ComfyUI 連線",)


def main():
    ap = argparse.ArgumentParser(description="Sid-simple-ui 環境自我檢查（唯讀）")
    ap.add_argument("--comfy-url",
                    default=os.environ.get("COMFY_URL") or "http://127.0.0.1:8188",
                    help="ComfyUI 位址（預設取環境變數 COMFY_URL，或 http://127.0.0.1:8188）")
    ap.add_argument("--ui-port", type=int, default=int(os.environ.get("SIMPLE_UI_PORT") or 7860),
                    help="Sid-simple-ui 預期使用的埠號（預設 7860）")
    ap.add_argument("--timeout", type=float, default=2.0, help="HTTP 連線逾時秒數（預設 2 秒）")
    ap.add_argument("--no-network", action="store_true",
                    help="不對外連線，只做本機檔案、埠號與文件檢查（CI 用）")
    ap.add_argument("--json", action="store_true", help="以 JSON 輸出（方便 agent 解析）")
    args = ap.parse_args()

    checks = [
        ("Python 版本", check_python()),
        ("專案檔案", check_repo_files()),
        ("ComfyUI 連線", check_comfy(args.comfy_url, args.timeout, not args.no_network)),
        ("Sid-simple-ui 埠號", check_ui_port(args.ui_port, args.timeout)),
        ("資料目錄", check_data_dir()),
        ("ComfyUI 輸出資料夾", check_output_dir()),
        ("瀏覽器 localStorage", check_localstorage()),
        ("選用功能", check_optional()),
        ("Node.js（測試用）", check_node()),
        ("文件一致性", check_doc_consistency()),
    ]

    results = []
    for title, (status, lines) in checks:
        results.append({"title": title, "status": status, "lines": lines})

    doc_status = ""
    for item in results:
        if item["title"] == "文件一致性":
            doc_status = item["status"]
    exit_code = 1 if doc_status == WARN else 0

    if args.json:
        print(json.dumps({"checkedAt": datetime.now().isoformat(timespec="seconds"),
                          "checks": results}, ensure_ascii=False, indent=2))
        return exit_code

    try:
        sys.stdout.reconfigure(encoding="utf-8")
    except Exception:
        pass

    print("=== Sid-simple-ui 環境自我檢查（唯讀）===")
    print("檢查時間：%s" % datetime.now().strftime("%Y-%m-%d %H:%M:%S"))
    print("說明：本腳本只讀取狀態，不會啟動或停止任何服務，也不會修改任何檔案或設定。")
    print("")
    for i, item in enumerate(results, 1):
        print("[%d] %s" % (i, item["title"]))
        print("    狀態：%s" % item["status"])
        for line in item["lines"]:
            print("    - %s" % line)
        print("")
    counts = {}
    for item in results:
        counts[item["status"]] = counts.get(item["status"], 0) + 1
    print("總結：正常 %d 項、需要注意 %d 項、不影響 %d 項" % (
        counts.get(OK, 0), counts.get(WARN, 0), counts.get(INFO, 0)))
    if doc_status == WARN:
        print("文件一致性有問題：請先修正 quickstart 與程式碼的不一致處。")
    elif counts.get(WARN, 0):
        print("請先處理上面標示「需要注意」的項目，再依 docs/agent-quickstart.md 的啟動步驟操作。")
    else:
        print("環境大致就緒，可依 docs/agent-quickstart.md 的啟動步驟操作。")
    return exit_code


if __name__ == "__main__":
    try:
        sys.exit(main())
    except SystemExit:
        raise
    except Exception as exc:
        try:
            sys.stdout.reconfigure(encoding="utf-8")
        except Exception:
            pass
        print("自我檢查發生未預期的錯誤（已忽略，不影響你的環境）：%s" % exc)
        sys.exit(0)
