"""隔離測試 LoRA 回收筒 API；只在 TemporaryDirectory 內建立／移動測試檔。"""
import io
import json
import os
import sys
import tempfile
from pathlib import Path

ROOT = str(Path(__file__).resolve().parent.parent)
sys.path.insert(0, ROOT)
from types import SimpleNamespace

import server

# 資料目錄指到暫存：金鑰檔、lora_settings.json、civitai_suggestions.json 的路徑都跟著 DATA_DIR 走，
# 不覆寫就會指向使用者真實的 %LOCALAPPDATA%\SidSimpleUI（比照 lora_api_test.py）。
DATA_TMP = tempfile.TemporaryDirectory(prefix="sid-lora-recycle-data-")
server.DATA_DIR = DATA_TMP.name
server._KEY_PATH = os.path.join(DATA_TMP.name, server.KEY_FILE_NAME)


PASSED = 0


def check(name, condition, detail=""):
    global PASSED
    if not condition:
        raise AssertionError("%s: %s" % (name, detail))
    PASSED += 1
    print("  PASS " + name)


class FakeHandler:
    _history_guard = server.H._history_guard
    _history_body = server.H._history_body

    def __init__(self, body, headers=None):
        raw = json.dumps(body).encode("utf-8")
        self.headers = {
            "X-SimpleUI": "1",
            "Origin": "http://127.0.0.1:8765",
            "Content-Length": str(len(raw)),
        }
        if headers:
            self.headers.update(headers)
        self.rfile = io.BytesIO(raw)
        self.server = SimpleNamespace(server_address=("127.0.0.1", 8765))
        self.result = None

    def _json(self, status, payload):
        self.result = (status, payload)
        return self.result

    def _drain(self, size):
        self.rfile.read(size)


def call(body, headers=None):
    handler = FakeHandler(body, headers)
    server.H._lora_recycle(handler)
    return handler.result


def main():
    original_list = server.fetch_lora_list
    original_bridge = server._lora_bridge_lookup
    original_shell = server._shell_recycle
    original_reparse = server._path_has_reparse_component
    try:
        with tempfile.TemporaryDirectory(prefix="sid-lora-recycle-test-") as td:
            root = Path(td) / "loras"
            root.mkdir()
            model = root / "Miku.safetensors"
            model.write_bytes(b"test-only-model")
            trash = Path(td) / "recycle-bin"
            trash.mkdir()

            server.fetch_lora_list = lambda: (["Miku.safetensors"], "")
            server._lora_bridge_lookup = lambda name: ({
                "ok": True, "candidate_count": 1,
                "path": str(model), "root": str(root),
            }, "")

            # API 同源守衛。
            moved_calls = []
            server._shell_recycle = lambda path: (moved_calls.append(path) or (True, ""))
            status, body = call({"name": "Miku.safetensors"},
                                {"X-SimpleUI": "", "Origin": "http://127.0.0.1:8765"})
            check("缺少 X-SimpleUI → 403，完全不觸發 Shell",
                  status == 403 and not moved_calls, (status, body))
            status, body = call({"name": "Miku.safetensors"},
                                {"Origin": "http://evil.example"})
            check("跨站 Origin → 403", status == 403 and not moved_calls, (status, body))

            # bridge 的絕對路徑不得透過既有 /comfy 反向代理洩漏給瀏覽器。
            class ProxyGuard:
                path = "/comfy/simpleui/lora-path?name=Miku.safetensors"
                proxied = False
                def _json(self, status, payload):
                    self.result = (status, payload)
                    return self.result
                def _proxy(self):
                    self.proxied = True
            proxy_guard = ProxyGuard()
            server.H.do_GET(proxy_guard)
            check("拒絕瀏覽器透過 /comfy 代理讀取 bridge 絕對路徑",
                  proxy_guard.result[0] == 404 and not proxy_guard.proxied,
                  proxy_guard.result)

            # 名稱與清單必須匹配。
            status, body = call({"name": "../Miku.safetensors"})
            check("拒絕路徑跳脫名稱", status == 400 and not moved_calls, (status, body))
            server.fetch_lora_list = lambda: (["Other.safetensors"], "")
            status, body = call({"name": "Miku.safetensors"})
            check("模型不在即時清單 → 404", status == 404 and not moved_calls, (status, body))
            server.fetch_lora_list = lambda: (["Miku.safetensors"], "")

            # bridge 未安裝、歧義路徑與路徑越界都不得進入 Shell。
            server._lora_bridge_lookup = lambda name: (None, "UNREACHABLE")
            status, body = call({"name": "Miku.safetensors"})
            check("bridge 不可用 → 明確失敗且不觸發 Shell",
                  status == 503 and not moved_calls, (status, body))
            server._lora_bridge_lookup = lambda name: ({
                "ok": True, "candidate_count": 2,
                "path": str(model), "root": str(root),
            }, "")
            status, body = call({"name": "Miku.safetensors"})
            check("同名模型歧義 → 拒絕", status == 409 and body["code"] == "LORA_PATH_AMBIGUOUS",
                  (status, body))
            server._lora_bridge_lookup = lambda name: ({
                "ok": True, "candidate_count": 1,
                "path": str(Path(td) / "outside.safetensors"), "root": str(root),
            }, "")
            status, body = call({"name": "Miku.safetensors"})
            check("路徑與 root/name 不符 → 拒絕", status == 409 and not moved_calls, (status, body))

            # Reparse point / symlink 任何一層都拒絕。
            server._lora_bridge_lookup = lambda name: ({
                "ok": True, "candidate_count": 1,
                "path": str(model), "root": str(root),
            }, "")
            server._path_has_reparse_component = lambda path: True
            status, body = call({"name": "Miku.safetensors"})
            check("reparse point → 拒絕", status == 409 and body["code"] == "LORA_REPARSE_POINT",
                  (status, body))
            server._path_has_reparse_component = original_reparse

            # 真實 API 成功路徑以隔離目錄模擬 Shell 移動；不接觸正式模型。
            def fake_shell(path):
                os.replace(path, str(trash / Path(path).name))
                return True, ""
            server._shell_recycle = fake_shell
            status, body = call({"name": "Miku.safetensors"})
            check("成功回應只回 recycled 狀態、不洩漏絕對路徑",
                  status == 200 and body == {"ok": True, "status": "recycled"} and
                  not model.exists() and (trash / model.name).exists(),
                  (status, body))

            # Shell 失敗必須如實回報，原始檔保留。
            model.write_bytes(b"test-only-model")
            server._shell_recycle = lambda path: (False, "模擬 Shell 失敗")
            status, body = call({"name": "Miku.safetensors"})
            check("Shell 失敗 → 500 且測試原檔保留",
                  status == 500 and body["code"] == "RECYCLE_FAILED" and model.exists(),
                  (status, body))

            # 路徑驗證拒絕非 safetensors、目錄及不存在檔案。
            p, code = server._validate_live_lora_path("Miku.safetensors", {
                "ok": True, "candidate_count": 1, "path": str(root), "root": str(root)
            })
            check("拒絕把資料夾當成模型檔", p is None and code == "LORA_PATH_MISMATCH",
                  (p, code))
            check("Shell 實作明確使用 FOF_ALLOWUNDO，不呼叫永久刪除 API",
                  "0x0040" in __import__("inspect").getsource(original_shell) and
                  "os.remove(" not in __import__("inspect").getsource(original_shell))

    finally:
        server.fetch_lora_list = original_list
        server._lora_bridge_lookup = original_bridge
        server._shell_recycle = original_shell
        server._path_has_reparse_component = original_reparse

    print("\n結果：%d PASS" % PASSED)


if __name__ == "__main__":
    main()
