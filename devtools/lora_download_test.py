"""lora_download_test.py — 探索一鍵下載的隔離 mock 測試

全部使用 127.0.0.1 隨機 port：mock Civitai metadata + mock CDN + mock Comfy bridge
+ 臨時 LoRA 資料夾 + 臨時 simple_ui server。不連真實 Civitai／CDN／正式 7860/8188，
不下載真實模型、不碰正式模型資料夾；金鑰用假值，且只驗證「絕不送到 CDN」。
執行：python devtools/lora_download_test.py
"""

import hashlib
import http.server
import json
import os
import shutil
import socket
import sys
import tempfile
import threading
import time
import urllib.error
import urllib.parse
import urllib.request

# Windows CI runner 的 stdout 預設是 cp1252，印中文會 UnicodeEncodeError 而讓
# 測試整個崩掉；這裡把 stdout／stderr 固定成 UTF-8（唯讀設定，不影響產品行為）。
try:
    sys.stdout.reconfigure(encoding="utf-8")
    sys.stderr.reconfigure(encoding="utf-8")
except Exception:
    pass

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
import server  # noqa: E402

VID = 2211883
FILE_ID = 77331
NAME = "IFL_v1.0_IL.safetensors"
BODY = b"mock-lora-bytes-only-for-tests" * 8
SHA = hashlib.sha256(BODY).hexdigest()
SIZE = len(BODY)

MOCK = {
    "version": None,
    "version_code": 200,
    "download": {
        "mode": "normal", "body": BODY, "sha": SHA, "code": 200,
        "content_type": "application/octet-stream", "headers": [],
    },
    "roots": [],
}


class MockAll(http.server.BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def log_message(self, *args):
        pass

    def _send(self, code, raw, ctype="application/json", extra=None):
        self.send_response(code)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(raw)))
        for key, value in (extra or {}).items():
            self.send_header(key, value)
        self.end_headers()
        try:
            self.wfile.write(raw)
        except (BrokenPipeError, ConnectionResetError):
            pass

    def _json(self, code, obj):
        self._send(code, json.dumps(obj).encode("utf-8"))

    def do_GET(self):
        parts = urllib.parse.urlsplit(self.path)
        path = parts.path
        if path == "/api/v1/model-versions/%d" % VID:
            code = MOCK["version_code"]
            if code != 200:
                return self._json(code, {"error": "mock error"})
            return self._json(200, MOCK["version"] or {})
        if path.startswith("/simpleui/lora-roots"):
            if self.headers.get("X-Sid-SimpleUI-Bridge") != "1":
                return self._json(403, {"ok": False, "code": "FORBIDDEN"})
            return self._json(200, {"ok": True, "roots": list(MOCK["roots"])})
        if path == "/api/download/models/%d" % VID:
            dl = MOCK["download"]
            dl["headers"].append(dict(self.headers.items()))
            mode = dl["mode"]
            if mode == "http401":
                return self._json(401, {"error": "need auth"})
            if mode == "http403":
                return self._json(403, {"error": "no permission"})
            if mode == "http404":
                return self._json(404, {"error": "missing"})
            if mode == "redirect_bad":
                return self._send(302, b"", extra={"Location": "https://evil.example/steal"})
            if mode == "redirect_ok" and not (urllib.parse.parse_qs(parts.query).get("final")):
                target = "/api/download/models/%d?fileId=%d&final=1" % (VID, FILE_ID)
                return self._send(302, b"", extra={"Location": target})
            if mode == "cut":
                # 宣告完整長度，但只送一半就關閉連線。
                self.send_response(200)
                self.send_header("Content-Type", dl["content_type"])
                self.send_header("Content-Length", str(len(dl["body"])))
                self.end_headers()
                try:
                    self.wfile.write(dl["body"][: len(dl["body"]) // 3])
                    self.wfile.flush()
                    self.close_connection = True
                except (BrokenPipeError, ConnectionResetError):
                    pass
                return
            if mode == "wrong_type":
                return self._send(200, b"<html>login</html>", "text/html")
            if mode == "slow":
                # 慢慢送，讓測試有時間在串流中途送出取消請求。
                self.send_response(200)
                self.send_header("Content-Type", dl["content_type"])
                self.send_header("Content-Length", str(len(dl["body"])))
                self.end_headers()
                chunk = max(1, len(dl["body"]) // 20)
                try:
                    for i in range(0, len(dl["body"]), chunk):
                        self.wfile.write(dl["body"][i:i + chunk])
                        self.wfile.flush()
                        time.sleep(0.1)
                except (BrokenPipeError, ConnectionResetError):
                    pass
                return
            raw = dl["body"]
            extra = {"X-Mock-Cdn": "1"}
            if dl.get("declare_length", True):
                pass  # _send 已送 Content-Length
            return self._send(dl.get("code", 200), raw, dl["content_type"], extra)
        return self._json(404, {"error": "not found"})


def free_port():
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


def serve(handler):
    srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), handler)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    return srv


mock = serve(MockAll)
base = "http://127.0.0.1:%d" % mock.server_address[1]
server.COMFY = base
server.CIVITAI_API = base + "/api/v1"
server.CIVITAI_DOWNLOAD_BASE = base + "/api/download/models"

# 假金鑰：只驗證它「只會出現在第一跳、絕不送到 CDN」；不讀真實金鑰。
FAKE_KEY = "fake-key-for-tests"


def _fake_key():
    return FAKE_KEY


server.read_api_key = _fake_key

tmp = tempfile.TemporaryDirectory(prefix="sid-download-test-")
# 資料目錄也指到暫存：下載流程寫入的作者建議詞快取（civitai_suggestions.json）跟著 DATA_DIR 走，
# 不覆寫就會寫進使用者真實的 %LOCALAPPDATA%\SidSimpleUI（比照 lora_personal_key_test.py）。
server.DATA_DIR = os.path.join(tmp.name, "data")
server._KEY_PATH = os.path.join(server.DATA_DIR, server.KEY_FILE_NAME)
server.LOG_DIR = os.path.join(tmp.name, "logs")
ROOT_DIR = os.path.join(tmp.name, "roots")
os.makedirs(ROOT_DIR, exist_ok=True)
MOCK["roots"] = [ROOT_DIR]
app = server.S(("127.0.0.1", 0), server.H)
UI_PORT = app.server_address[1]
threading.Thread(target=app.serve_forever, daemon=True).start()

passed = 0
failed = []


def check(cond, msg):
    if not cond:
        raise AssertionError(msg)


def test(name, fn):
    global passed
    try:
        fn()
    except AssertionError as exc:
        failed.append(name)
        print("  FAIL " + name + "\n    " + str(exc))
        return
    passed += 1
    print("  PASS " + name)


def reset():
    for entry in os.listdir(ROOT_DIR):
        path = os.path.join(ROOT_DIR, entry)
        if os.path.isdir(path):
            shutil.rmtree(path)
        else:
            os.remove(path)
    MOCK["roots"] = [ROOT_DIR]
    MOCK["version_code"] = 200
    MOCK["version"] = version_body()
    MOCK["download"] = {
        "mode": "normal", "body": BODY, "code": 200,
        "content_type": "application/octet-stream", "headers": [],
        "declare_length": True,
    }


def version_body(**kw):
    name = kw.get("name", NAME)
    size = kw.get("size", SIZE)
    sha = kw.get("sha", SHA)
    count = kw.get("count", 1)
    files = []
    for i in range(count):
        files.append({
            "id": FILE_ID + i, "name": name if i == 0 else "second.safetensors",
            "sizeKB": size / 1024.0, "primary": kw.get("primary", True),
            "hashes": {"SHA256": sha},
            "downloadUrl": base + "/api/download/models/%d" % VID,
        })
    if kw.get("no_files"):
        files = []
    if kw.get("remove_sha"):
        files[0].pop("hashes", None)
    return {
        "id": VID, "name": "mock version", "modelId": 9001,
        "trainedWords": ["miku", "blue eyes, smile"], "files": files,
    }


def post(body, headers=None, path="/api/civitai/download/start"):
    hdr = {"Content-Type": "application/json", "X-SimpleUI": "1"}
    hdr.update(headers or {})
    req = urllib.request.Request(
        "http://127.0.0.1:%d%s" % (UI_PORT, path),
        data=json.dumps(body).encode("utf-8"), headers=hdr, method="POST")
    try:
        with urllib.request.urlopen(req, timeout=20) as r:
            return r.status, json.loads(r.read() or b"{}")
    except urllib.error.HTTPError as e:
        return e.code, json.loads(e.read() or b"{}")


def run_download(**kw):
    reset()
    if kw.get("version"):
        MOCK["version"] = kw["version"]
    if kw.get("version_code"):
        MOCK["version_code"] = kw["version_code"]
    for key, value in kw.get("cdn", {}).items():
        MOCK["download"][key] = value
    if "roots" in kw:
        MOCK["roots"] = kw["roots"]
    return post(kw.get("payload", {"versionId": VID}), kw.get("headers"))


def part_files():
    return [n for n in os.listdir(ROOT_DIR) if n.startswith(".") and n.endswith(".part")]


def t_success():
    st, body = run_download()
    check(st == 200 and body.get("ok") is True, str(body))
    check(body["file"]["name"] == NAME and body["file"]["size"] == SIZE, str(body))
    a = body["author"]
    check(a["versionId"] == VID and a["groups"] == [["miku"], ["blue eyes", "smile"]], str(a))
    check(len(a["fingerprint"]) == 16 and a["fetchedAt"] > 0, str(a))
    installed = os.path.join(ROOT_DIR, NAME)
    check(os.path.isfile(installed), "模型未安裝")
    with open(installed, "rb") as f:
        check(hashlib.sha256(f.read()).hexdigest() == SHA, "安裝內容不符")
    check(not part_files(), "殘留 .part：%r" % part_files())
    check(all("Authorization" not in h for h in MOCK["download"]["headers"]),
          "Authorization 被送到 CDN：%r" % MOCK["download"]["headers"])


def t_filename_invalid():
    for bad in ("../evil.safetensors", "folder/evil.safetensors",
                "C:\\evil.safetensors", "evil.ckpt", "CON.safetensors",
                "LPT9.safetensors", "x .safetensors"):
        st, body = run_download(version=version_body(name=bad))
        check(st == 409 and body.get("code") == "FILENAME_INVALID", "%s → %r" % (bad, body))
        check(not part_files(), "非法檔名仍留下暫存檔：%s" % bad)


def t_primary_missing_or_ambiguous():
    st, body = run_download(version=version_body(no_files=True))
    check(st == 409 and body["code"] == "METADATA_AMBIGUOUS", str(body))
    st, body = run_download(version=version_body(count=2))
    check(st == 409 and body["code"] == "METADATA_AMBIGUOUS", str(body))


def t_no_sha():
    st, body = run_download(version=version_body(remove_sha=True))
    check(st == 409 and body["code"] == "NO_SHA256", str(body))


def t_sha_mismatch():
    st, body = run_download(cdn={"body": BODY + b"tampered"})
    check(st == 502 and body["code"] == "SHA_MISMATCH", str(body))
    check(not os.path.exists(os.path.join(ROOT_DIR, NAME)), "SHA 不符仍安裝")
    check(not part_files(), "SHA 不符殘留暫存檔")


def t_size_mismatch():
    st, body = run_download(cdn={"body": BODY + b"x" * 4096})
    check(st == 502 and body["code"] == "SIZE_MISMATCH", str(body))
    check(not part_files(), "大小不符殘留暫存檔")


def t_name_conflict():
    reset()
    existing = os.path.join(ROOT_DIR, NAME)
    with open(existing, "wb") as f:
        f.write(b"do-not-touch")
    st, body = post({"versionId": VID})
    check(st == 409 and body["code"] == "NAME_CONFLICT", str(body))
    with open(existing, "rb") as f:
        check(f.read() == b"do-not-touch", "既有模型被改動")


def t_bridge_offline():
    old = server.COMFY
    try:
        server.COMFY = "http://127.0.0.1:%d" % free_port()
        reset()
        st, body = post({"versionId": VID})
    finally:
        server.COMFY = old
    check(st == 503 and body["code"] == "LORA_BRIDGE_UNAVAILABLE", str(body))
    check(not os.path.exists(os.path.join(ROOT_DIR, NAME)), "bridge 離線仍安裝")


def t_roots_invalid():
    unsafe = os.path.join(tmp.name, "..", "escape")
    st, body = run_download(roots=["relative/path", unsafe, os.path.join(tmp.name, "missing")])
    check(st == 503 and body["code"] == "NO_WRITABLE_LORA_DIR", str(body))
    check(not os.path.exists(os.path.join(ROOT_DIR, NAME)), "roots 無效仍安裝")


def t_unsafe_redirect():
    st, body = run_download(cdn={"mode": "redirect_bad"})
    check(st == 502 and body["code"] == "UNSAFE_REDIRECT", str(body))
    check(not part_files() and not os.path.exists(os.path.join(ROOT_DIR, NAME)),
          "不安全 redirect 仍留下檔案")


def t_allowed_redirect():
    st, body = run_download(cdn={"mode": "redirect_ok"})
    check(st == 200 and body.get("ok") is True, str(body))
    check(os.path.isfile(os.path.join(ROOT_DIR, NAME)), "允許的 redirect 沒有安裝")


def t_host_allowlist_unit():
    check(server._download_url_ok("https://civitai.com/api/download/models/1?fileId=2"), "官方 host 被拒")
    check(server._download_url_ok("https://b2.civitai.com/a.safetensors"), "CDN host 被拒")
    check(not server._download_url_ok("https://evil.civitai.com/a.safetensors"), "任意子網域未被拒")
    check(not server._download_url_ok("https://evil.example/a.safetensors"), "外部 host 未被拒")
    check(not server._download_url_ok("https://civitai.com@evil.example/a"), "userinfo 未被拒")


def t_auth_needed():
    st, body = run_download(cdn={"mode": "http401"})
    check(st == 403 and body["code"] == "KEY_REQUIRED", str(body))
    check("手動下載" in body["error"], "401 文案應提供手動下載指引")
    check("權限" in body["error"], "401 文案應說明可能是金鑰權限不足")
    st, body = run_download(cdn={"mode": "http403"})
    check(st == 403 and body["code"] == "NO_PERMISSION", str(body))
    st, body = run_download(cdn={"mode": "http404"})
    check(st == 404 and body["code"] == "MODEL_NOT_FOUND", str(body))


def t_interrupted():
    st, body = run_download(cdn={"mode": "cut"})
    check(st == 502 and body["code"] == "DOWNLOAD_FAILED", str(body))
    check(not part_files(), "中斷後殘留暫存檔：%r" % part_files())
    check(not os.path.exists(os.path.join(ROOT_DIR, NAME)), "中斷後仍安裝模型")


def t_bad_content_type():
    st, body = run_download(cdn={"mode": "wrong_type"})
    check(st == 502 and body["code"] == "BAD_CONTENT_TYPE", str(body))
    check(not part_files(), "錯誤內容型別仍留下暫存檔")


def t_rejects_arbitrary_input():
    reset()
    st, body = post({"versionId": "http://evil.example/model"})
    check(st == 400 and body["code"] == "BAD_VERSION_ID", str(body))
    st, body = post({"versionId": VID}, {"X-SimpleUI": "0"})
    check(st == 403 and body["code"] == "FORBIDDEN", str(body))
    st, body = post({"versionId": VID}, {"Origin": "http://evil.example"})
    check(st == 403 and body["code"] == "FORBIDDEN", str(body))


def t_fingerprint_shared():
    reset()
    info, code, _ = server.civitai_version_meta(VID)
    check(code == "" and info["fingerprint"], str(info))
    st, body = post({"versionId": VID})
    check(st == 200 and body["author"]["fingerprint"] == info["fingerprint"],
          "下載與手動取得的 fingerprint 不一致")


def t_cancel_stops_download():
    reset()
    MOCK["download"]["mode"] = "slow"
    result = {}

    def run():
        result["r"] = post({"versionId": VID})

    th = threading.Thread(target=run)
    th.start()
    deadline = time.time() + 5
    active = False
    while time.time() < deadline:
        with server._dl_lock:
            active = VID in server._dl_active
        if active:
            break
        time.sleep(0.01)
    check(active, "下載沒有開始")
    st, body = post({"versionId": VID}, path="/api/civitai/download/cancel")
    check(st == 200 and body.get("cancelled") is True, str(body))
    th.join(15)
    check(not th.is_alive(), "取消後下載執行緒沒有結束")
    check(result["r"][1].get("code") == "CANCELLED", str(result.get("r")))
    check(not os.path.exists(os.path.join(ROOT_DIR, NAME)), "取消後仍安裝模型")
    check(not part_files(), "取消後殘留暫存檔：%r" % part_files())
    with server._dl_lock:
        check(not server._dl_active and not server._dl_cancel, "取消狀態沒有清理")


def t_cancel_when_idle():
    reset()
    st, body = post({"versionId": VID}, path="/api/civitai/download/cancel")
    check(st == 200 and body.get("cancelled") is False, str(body))


def t_auth_first_hop_only():
    check(server._download_auth_headers("https://civitai.com/api/download/models/1")
          == {"Authorization": "Bearer " + FAKE_KEY}, "官方第一跳未帶 Bearer")
    for url in ("https://b2.civitai.com/a.safetensors",
                "http://civitai.com/api/download/models/1",
                "https://civitai.com:8443/api/download/models/1",
                "https://user:pw@civitai.com/api/download/models/1",
                "https://evil.example/api/download/models/1"):
        check(server._download_auth_headers(url) == {}, "不該帶 Bearer：" + url)


def t_auth_without_key():
    old = server.read_api_key

    def missing():
        raise server.KeyStoreError("KEY_NOT_SET", "尚未設定")

    server.read_api_key = missing
    try:
        check(server._download_auth_headers("https://civitai.com/api/download/models/1") == {},
              "沒有金鑰仍帶 Bearer")
    finally:
        server.read_api_key = old


def t_redirect_strips_auth():
    handler = server._DownloadRedirect(["https://civitai.com/api/download/models/1"])
    req = urllib.request.Request("https://civitai.com/api/download/models/1",
                                 headers={"Authorization": "Bearer " + FAKE_KEY})
    new = handler.redirect_request(req, None, 302, "Found", {},
                                   "https://b2.civitai.com/a.safetensors")
    check(new is not None, "allowlist 內的 redirect 被拒絕")
    check(not any(k.lower() == "authorization" for k in new.headers),
          "Authorization 被帶到 CDN")


def t_download_log():
    reset()
    log_path = os.path.join(server.LOG_DIR, "lora_download.jsonl")
    before = os.path.getsize(log_path) if os.path.exists(log_path) else 0
    st, body = post({"versionId": VID})
    check(st == 200, str(body))
    with open(log_path, "rb") as f:
        f.seek(before)
        rows = [json.loads(line) for line in f.read().decode("utf-8").splitlines() if line.strip()]
    check(any(x.get("versionId") == VID and x.get("outcome") == "OK" for x in rows), repr(rows))
    check(all("path" not in x and "name" not in x for x in rows), "日誌含路徑或檔名")


def main():
    print("LoRA 一鍵下載隔離 mock 測試（全部本機、無真實 API／CDN／模型）")
    cases = [
        ("正常下載、驗證、安裝與作者建議", t_success),
        ("非法檔名一律拒絕", t_filename_invalid),
        ("primary 缺失或不唯一", t_primary_missing_or_ambiguous),
        ("缺少 SHA256 明確停止", t_no_sha),
        ("SHA256 不符取消安裝並清暫存", t_sha_mismatch),
        ("檔案大小不符取消安裝並清暫存", t_size_mismatch),
        ("同名檔衝突不覆蓋既有模型", t_name_conflict),
        ("Comfy bridge 離線明確停止", t_bridge_offline),
        ("roots 無效／不存在明確停止", t_roots_invalid),
        ("不安全 redirect 停止且不安裝", t_unsafe_redirect),
        ("allowlist 內 redirect 可完成安裝", t_allowed_redirect),
        ("CDN host allowlist 單元檢查", t_host_allowlist_unit),
        ("401/403/404 分類且不要求 API Key", t_auth_needed),
        ("下載中斷清理暫存檔", t_interrupted),
        ("非模型 Content-Type 停止", t_bad_content_type),
        ("拒絕任意 URL 與跨站請求", t_rejects_arbitrary_input),
        ("下載與手動取得共用 fingerprint", t_fingerprint_shared),
        ("取消請求中止串流並清理暫存", t_cancel_stops_download),
        ("沒有下載時取消是安全的 no-op", t_cancel_when_idle),
        ("下載結果寫入診斷日誌（不含路徑／檔名）", t_download_log),
        ("Bearer 只附加在官方第一跳", t_auth_first_hop_only),
        ("沒有金鑰時維持匿名下載", t_auth_without_key),
        ("redirect 到 CDN 時剝除 Authorization", t_redirect_strips_auth),
    ]
    for name, fn in cases:
        reset()
        test(name, fn)
    print("\n結果：%d PASS / %d FAIL" % (passed, len(failed)))
    if failed:
        print("失敗項目：" + "、".join(failed))
        raise SystemExit(1)


if __name__ == "__main__":
    try:
        main()
    finally:
        mock.shutdown()
        app.shutdown()
        tmp.cleanup()
