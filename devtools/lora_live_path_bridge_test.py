"""ComfyUI custom-node bridge 隔離測試；stub PromptServer/aiohttp/folder_paths，不啟動服務。"""
import asyncio
import importlib.util
import os
import sys
import tempfile
import types
from pathlib import Path


BRIDGE = (Path(__file__).resolve().parents[2] /
          "ComfyUI_windows_portable" / "ComfyUI" / "custom_nodes" /
          "sid_simple_ui_lora_bridge" / "__init__.py")
PASSED = 0


def check(name, condition, detail=""):
    global PASSED
    if not condition:
        raise AssertionError("%s: %s" % (name, detail))
    PASSED += 1
    print("  PASS " + name)


class FakeRoutes:
    def __init__(self):
        self.registered = {}

    def get(self, path):
        def decorator(fn):
            self.registered[path] = fn
            return fn
        return decorator


def load_bridge(folder_paths):
    routes = FakeRoutes()
    aiohttp = types.ModuleType("aiohttp")
    aiohttp.web = types.SimpleNamespace(
        json_response=lambda body, status=200: {"status": status, "body": body})
    server = types.ModuleType("server")
    server.PromptServer = types.SimpleNamespace(
        instance=types.SimpleNamespace(routes=routes))

    old = {key: sys.modules.get(key) for key in ("folder_paths", "aiohttp", "server")}
    sys.modules["folder_paths"] = folder_paths
    sys.modules["aiohttp"] = aiohttp
    sys.modules["server"] = server
    try:
        spec = importlib.util.spec_from_file_location("_sid_lora_bridge_test", str(BRIDGE))
        module = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(module)
        return module, routes
    finally:
        for key, value in old.items():
            if value is None:
                sys.modules.pop(key, None)
            else:
                sys.modules[key] = value


def main():
    if not BRIDGE.is_file():
        raise SystemExit("bridge file not found: %s" % BRIDGE)

    with tempfile.TemporaryDirectory(prefix="sid-lora-bridge-test-") as td:
        root1 = Path(td) / "root1"
        root2 = Path(td) / "root2"
        root1.mkdir()
        root2.mkdir()
        model = root1 / "Miku.safetensors"
        model.write_bytes(b"test-only")
        roots = [str(root1), str(root2)]

        def get_full_path(folder, name):
            for root in roots:
                candidate = Path(root) / name
                if candidate.is_file():
                    return str(candidate)
            raise FileNotFoundError(name)

        fake = types.ModuleType("folder_paths")
        fake.get_folder_paths = lambda folder: list(roots)
        fake.get_full_path_or_raise = get_full_path
        module, routes = load_bridge(fake)

        check("custom node 不新增可見 Workflow 節點", module.NODE_CLASS_MAPPINGS == {})
        check("已註冊 loopback path API", "/simpleui/lora-path" in routes.registered)
        check("已註冊 loopback roots API", "/simpleui/lora-roots" in routes.registered)
        check("接受一般 safetensors 相對名稱",
              module._safe_lora_name("Miku.safetensors") == "Miku.safetensors")
        for invalid in ("../evil.safetensors", "C:/evil.safetensors",
                        "/evil.safetensors", "folder//evil.safetensors",
                        "folder/./evil.safetensors", "x:stream.safetensors",
                        "evil.ckpt", "folder/../evil.safetensors"):
            check("拒絕不安全名稱：" + invalid, module._safe_lora_name(invalid) is None)

        info = module._resolve_lora_path("Miku.safetensors")
        check("live resolver 回傳唯一檔案與 root",
              info.get("ok") and info.get("candidate_count") == 1 and
              os.path.normcase(info.get("path")) == os.path.normcase(str(model)) and
              os.path.normcase(info.get("root")) == os.path.normcase(str(root1)),
              info)

        missing = module._resolve_lora_path("missing.safetensors")
        check("找不到檔案回 LORA_NOT_FOUND", missing.get("code") == "LORA_NOT_FOUND", missing)

        duplicate = root2 / "Miku.safetensors"
        duplicate.write_bytes(b"duplicate-test-only")
        ambiguous = module._resolve_lora_path("Miku.safetensors")
        check("多個 roots 有同名檔回報歧義數量",
              ambiguous.get("ok") and ambiguous.get("candidate_count") == 2, ambiguous)

        class Request:
            query = {"name": "Miku.safetensors"}
            headers = {"X-Sid-SimpleUI-Bridge": "1", "User-Agent": "SidSimpleUIBridge/1"}
            remote = "192.168.1.10"

        denied = asyncio.run(module._lora_path_route(Request()))
        check("非 loopback 來源回 403", denied["status"] == 403, denied)
        Request.remote = "127.0.0.1"
        Request.headers = {}
        no_header = asyncio.run(module._lora_path_route(Request()))
        check("缺少後端專用 Header 回 403", no_header["status"] == 403, no_header)
        Request.headers = {"X-Sid-SimpleUI-Bridge": "1", "User-Agent": "Mozilla/5.0"}
        browser_ua = asyncio.run(module._lora_path_route(Request()))
        check("瀏覽器 User-Agent 回 403", browser_ua["status"] == 403, browser_ua)
        Request.headers = {"X-Sid-SimpleUI-Bridge": "1", "User-Agent": "SidSimpleUIBridge/1"}
        allowed = asyncio.run(module._lora_path_route(Request()))
        check("loopback 來源可取得 bridge JSON", allowed["status"] == 200 and
              allowed["body"].get("candidate_count") == 2, allowed)

        roots_expected = list(roots)
        roots = asyncio.run(module._lora_roots_route(Request()))
        check("roots 回傳 live folder_paths 註冊順序", roots["status"] == 200 and
              roots["body"].get("roots") == roots_expected, roots)
        Request.remote = "192.168.1.10"
        denied_roots = asyncio.run(module._lora_roots_route(Request()))
        check("roots API 只給 loopback", denied_roots["status"] == 403, denied_roots)
        Request.remote = "127.0.0.1"
        fake.get_folder_paths = lambda folder: "not-a-list"
        bad_roots = asyncio.run(module._lora_roots_route(Request()))
        check("roots 格式異常明確失敗", bad_roots["body"].get("ok") is False, bad_roots)

    print("\n結果：%d PASS" % PASSED)


if __name__ == "__main__":
    main()
