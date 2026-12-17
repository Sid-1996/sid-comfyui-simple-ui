"""history_db.py — SQLite backed full image history for Sid-simple-ui.

設計原則（見 devtools/reports/history-library-architecture-slim-design.md）：
  * SQLite 是索引／metadata／使用者資料的唯一真相；圖片本體留在檔案系統。
  * 一次生成 = 一個 SQLite transaction；不建立 JSONL 第二真相、不做 write thread。
  * 前端只傳 image_id；後端自己查 DB 決定檔案位置並做路徑邊界檢查。
  * 輸出根未確認時寫 pending_ingest，不猜路徑、不碰 ComfyUI 啟動器。

本模組只用 Python 標準庫；所有函式都能傳入獨立 db_path，方便隔離測試，
不依賴 server.py 的全域狀態，也不會在 import 時建立任何 DB。
"""

import hashlib
import json
import math
import os
import re
import shutil
import sqlite3
import time
import zlib

SCHEMA_VERSION = 1
SEP = "\u241f"                      # location_key 分隔字元
ALLOWED_EXT = {".png", ".jpg", ".jpeg", ".webp", ".gif"}
TRUSTED_META = {"ui_ingest", "legacy_localstorage"}
IMAGE_STATUS = ("ok", "missing", "duplicate", "offline", "removed", "deleted")
ROOT_STATUS = ("active", "offline", "invalid")
META_LEVELS = ("none", "partial", "full")
META_SOURCES = ("ui_ingest", "legacy_localstorage", "png_prompt_graph",
                "unparsed", "scan_basic", "manual")
PENDING_REASONS = ("root_unknown", "db_write_failed")
PENDING_STATES = ("pending", "indexed", "failed")
FRONT_PENDING_CAP = 50
MAX_RETRIES = 5

# images.created_at 的唯一單位：Unix epoch milliseconds。
# 奈秒值約在 1e18，毫秒值約在 1e12；用「換算後是否落在合理毫秒範圍」判定，
# 不要只因數值大就盲目除以一百萬。
MS_MIN = 946_684_800_000        # 2000-01-01T00:00:00Z (ms)
MS_MAX = 4_102_444_800_000      # 2100-01-01T00:00:00Z (ms)
NS_PER_MS = 1_000_000
NS_MIN = MS_MIN * NS_PER_MS
NS_MAX = MS_MAX * NS_PER_MS


class HistoryDBError(Exception):
    """附穩定 code 的歷史資料庫錯誤。"""

    def __init__(self, code, message):
        super().__init__(message)
        self.code = code
        self.message = message


def now_ms():
    return int(time.time() * 1000)


def _created_at_ms(value):
    """把外部時間值正規化為 epoch milliseconds（唯一寫入單位）。

    - 毫秒量級（含較早的舊 gallery 小值）原樣保留。
    - 奈秒量級且換算後落在合理毫秒範圍，才用整數除法 // NS_PER_MS 轉換。
    - 字串、bool、0、負數、換算後仍超範圍等異常值退回 now_ms()，不猜測。
    """
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        return now_ms()
    try:
        n = int(value)
    except (TypeError, ValueError, OverflowError):
        return now_ms()
    if n <= 0:
        return now_ms()
    if n <= MS_MAX:
        return n
    ms = n // NS_PER_MS
    if MS_MIN <= ms <= MS_MAX:
        return ms
    return now_ms()


# ── 連線與 PRAGMA ────────────────────────────────────────────────────────────

def open_db(db_path):
    """開啟連線並設定每次連線都要設的 PRAGMA。不建立 schema。"""
    parent = os.path.dirname(os.path.abspath(db_path))
    if parent:
        os.makedirs(parent, exist_ok=True)
    conn = sqlite3.connect(db_path, timeout=5.0)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON")
    conn.execute("PRAGMA busy_timeout = 5000")
    # journal_mode 不能在同一 transaction 內改；獨立執行且忽略回傳值。
    try:
        conn.execute("PRAGMA journal_mode = WAL")
        conn.execute("PRAGMA synchronous = NORMAL")
    except sqlite3.DatabaseError:
        pass
    return conn


# DDL 逐條執行：executescript() 會隱式 COMMIT，會破壞呼叫端的 BEGIN IMMEDIATE。
_SCHEMA_SQL = """
    CREATE TABLE IF NOT EXISTS schema_meta (
      version INTEGER PRIMARY KEY
    );

    CREATE TABLE IF NOT EXISTS history_roots (
      root_id        TEXT PRIMARY KEY,
      display_name   TEXT NOT NULL,
      path_real      TEXT NOT NULL UNIQUE,
      source_type    TEXT NOT NULL CHECK (source_type IN ('ui_output','user_added')),
      authorized     INTEGER NOT NULL CHECK (authorized IN (0,1)),
      readable       INTEGER NOT NULL CHECK (readable IN (0,1)),
      writable       INTEGER NOT NULL CHECK (writable IN (0,1)),
      delete_allowed INTEGER NOT NULL CHECK (delete_allowed IN (0,1)),
      status         TEXT NOT NULL CHECK (status IN ('active','offline','invalid')),
      last_scan_at   INTEGER,
      confirmed_at   INTEGER,
      created_at     INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS images (
      image_id       TEXT PRIMARY KEY,
      root_id        TEXT NOT NULL REFERENCES history_roots(root_id) ON DELETE RESTRICT,
      rel_path       TEXT NOT NULL,
      location_key   TEXT NOT NULL UNIQUE,
      filename       TEXT NOT NULL,
      file_size      INTEGER,
      mtime_ns       INTEGER,
      width          INTEGER,
      height         INTEGER,
      format         TEXT,
      created_at     INTEGER,
      indexed_at     INTEGER NOT NULL,
      status         TEXT NOT NULL DEFAULT 'ok'
                       CHECK (status IN ('ok','missing','duplicate','offline','removed','deleted')),
      content_sha256 TEXT,
      meta_level     TEXT NOT NULL DEFAULT 'none'
                       CHECK (meta_level IN ('none','partial','full'))
    );
    CREATE INDEX IF NOT EXISTS idx_images_order
      ON images(created_at DESC, image_id);

    CREATE TABLE IF NOT EXISTS generation (
      image_id          TEXT PRIMARY KEY REFERENCES images(image_id) ON DELETE CASCADE,
      generation_id     TEXT NOT NULL,
      legacy_fingerprint TEXT UNIQUE,
      prompt            TEXT,
      prompt_present    INTEGER NOT NULL CHECK (prompt_present IN (0,1)),
      neg               TEXT,
      neg_present       INTEGER NOT NULL CHECK (neg_present IN (0,1)),
      extra_raw         TEXT,
      extra_present     INTEGER NOT NULL CHECK (extra_present IN (0,1)),
      sel_json          TEXT,
      sel_present       INTEGER NOT NULL CHECK (sel_present IN (0,1)),
      prompt_model_json TEXT,
      seed              INTEGER,
      steps             INTEGER,
      cfg               REAL,
      sampler           TEXT,
      scheduler         TEXT,
      ckpt              TEXT,
      width             INTEGER,
      height            INTEGER,
      batch_size        INTEGER,
      loras_json        TEXT,
      loras_present     INTEGER NOT NULL CHECK (loras_present IN (0,1)),
      meta_source       TEXT NOT NULL,
      raw_graph_json    TEXT,
      created_at        INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_generation_job
      ON generation(generation_id);

    CREATE TABLE IF NOT EXISTS user_meta (
      image_id     TEXT PRIMARY KEY REFERENCES images(image_id) ON DELETE RESTRICT,
      favorite     INTEGER NOT NULL DEFAULT 0 CHECK (favorite IN (0,1)),
      hidden       INTEGER NOT NULL DEFAULT 0 CHECK (hidden IN (0,1)),
      tags_json    TEXT NOT NULL DEFAULT '[]',
      note         TEXT NOT NULL DEFAULT '',
      source_label TEXT,
      version      INTEGER NOT NULL DEFAULT 0,
      updated_at   INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS pending_ingest (
      generation_id TEXT PRIMARY KEY,
      payload_json  TEXT NOT NULL,
      reason        TEXT NOT NULL CHECK (reason IN ('root_unknown','db_write_failed')),
      status        TEXT NOT NULL CHECK (status IN ('pending','indexed','failed')),
      attempts      INTEGER NOT NULL DEFAULT 0,
      created_at    INTEGER NOT NULL,
      updated_at    INTEGER NOT NULL
    );

CREATE TABLE IF NOT EXISTS app_state (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
"""

_SCHEMA_DDL = tuple(stmt.strip() for stmt in _SCHEMA_SQL.split(";") if stmt.strip())


def _create_schema(conn):
    """建立全部表格；DDL 必須參與呼叫端 transaction，不用 executescript 隱式 COMMIT。"""
    for stmt in _SCHEMA_DDL:
        conn.execute(stmt)


def backup_db(db_path, backup_dir, tag=""):
    """用 SQLite Backup API 做可恢復備份；回傳備份檔路徑。"""
    os.makedirs(backup_dir, exist_ok=True)
    safe_tag = re.sub(r"[^A-Za-z0-9_-]", "", str(tag))[:24] or "backup"
    name = "history-%s-%d.sqlite3" % (safe_tag, now_ms())
    dest = os.path.join(backup_dir, name)
    src = open_db(db_path)
    dst = None
    try:
        dst = sqlite3.connect(dest)
        src.backup(dst)
    finally:
        if dst is not None:
            dst.close()
        src.close()
    return dest


def _restore_backup(db_path, backup_path):
    """migration 失敗時把備份檔複製回正式路徑，清掉 WAL/SHM 殘骸。"""
    if not backup_path or not os.path.isfile(backup_path):
        return False
    for suffix in ("-wal", "-shm"):
        try:
            if os.path.exists(db_path + suffix):
                os.remove(db_path + suffix)
        except OSError:
            pass
    shutil.copy2(backup_path, db_path)
    return True


def ensure_schema(db_path, backup_dir=None):
    """建立或升級 schema，可安全重複啟動。

    回傳 {"ok", "action", "version", "backup"}。失敗時擲 HistoryDBError；
    若曾建立備份，會先還原備份再回報，確保原資料不被半套 schema 破壞。
    """
    existed = os.path.exists(db_path)
    backup_path = None
    conn = None
    try:
        conn = open_db(db_path)
        if not existed:
            try:
                conn.execute("BEGIN IMMEDIATE")
                _create_schema(conn)
                conn.execute("INSERT INTO schema_meta(version) VALUES (?)", (SCHEMA_VERSION,))
                conn.commit()
            except Exception:
                conn.rollback()
                raise
            return {"ok": True, "action": "created", "version": SCHEMA_VERSION, "backup": None}

        row = conn.execute("SELECT version FROM schema_meta LIMIT 1").fetchone()
        version = int(row[0]) if row else 0
        if version > SCHEMA_VERSION:
            raise HistoryDBError(
                "SCHEMA_TOO_NEW",
                "歷史資料庫版本 %d 比本程式支援的 %d 還新，請先更新程式。" % (version, SCHEMA_VERSION))
        if version == SCHEMA_VERSION:
            # 確認必備表格都在，避免_schema_meta 在但表格被手動刪掉的極端情況
            names = {r[0] for r in conn.execute(
                "SELECT name FROM sqlite_master WHERE type='table'").fetchall()}
            need = {"images", "generation", "user_meta", "history_roots", "pending_ingest", "app_state"}
            if need.issubset(names):
                return {"ok": True, "action": "current", "version": version, "backup": None}

        if backup_dir:
            backup_path = backup_db(db_path, backup_dir, "pre-migrate-v%d" % version)
        try:
            conn.execute("BEGIN IMMEDIATE")
            _create_schema(conn)            # IF NOT EXISTS：只補缺少的表格
            conn.execute("DELETE FROM schema_meta")
            conn.execute("INSERT INTO schema_meta(version) VALUES (?)", (SCHEMA_VERSION,))
            conn.commit()
        except Exception:
            conn.rollback()
            raise
        return {"ok": True, "action": "migrated", "version": SCHEMA_VERSION,
                "backup": backup_path}
    except HistoryDBError:
        if backup_path:
            if conn is not None:
                conn.close()
                conn = None
            _restore_backup(db_path, backup_path)
        raise
    except Exception as exc:
        if backup_path:
            if conn is not None:
                conn.close()
                conn = None
            _restore_backup(db_path, backup_path)
        raise HistoryDBError("SCHEMA_FAILED", "建立歷史資料庫失敗：%s" % exc)
    finally:
        if conn is not None:
            conn.close()


def integrity_check(conn):
    row = conn.execute("PRAGMA integrity_check").fetchone()
    return row[0] if row else "unknown"


def get_app_state(conn, key, default=None):
    row = conn.execute("SELECT value FROM app_state WHERE key=?", (key,)).fetchone()
    if not row:
        return default
    try:
        return json.loads(row[0])
    except Exception:
        return default


def set_app_state(conn, key, value):
    conn.execute(
        "INSERT INTO app_state(key,value) VALUES (?,?) "
        "ON CONFLICT(key) DO UPDATE SET value=excluded.value",
        (key, json.dumps(value, ensure_ascii=False)))


# ── 路徑與 root ──────────────────────────────────────────────────────────────

def normalize_rel_path(rel):
    """Windows 安全正規化；拒絕遍歷、絕對路徑、ADS、控制字元。回傳 '/'.join 字串。"""
    if not isinstance(rel, str) or not rel.strip():
        raise HistoryDBError("PATH_INVALID", "檔案路徑不合法")
    text = rel.strip().replace("\\", "/")
    if "\0" in text or ":" in text or any(ord(c) < 32 for c in text):
        raise HistoryDBError("PATH_INVALID", "檔案路徑含不合法字元")
    if text.startswith("/") or re.match(r"^[A-Za-z]:", text):
        raise HistoryDBError("PATH_INVALID", "不接受絕對路徑")
    parts = [p for p in text.split("/") if p not in ("", ".")]
    if not parts or any(p == ".." for p in parts):
        raise HistoryDBError("PATH_INVALID", "檔案路徑含不合法的上層目錄")
    return "/".join(parts)


def location_key(root_id, rel, typ="output"):
    return SEP.join((str(root_id), normalize_rel_path(rel).casefold(), str(typ or "output")))


def _root_public(row):
    return {
        "root_id": row["root_id"],
        "display_name": row["display_name"],
        "path": row["path_real"],
        "source_type": row["source_type"],
        "authorized": bool(row["authorized"]),
        "readable": bool(row["readable"]),
        "writable": bool(row["writable"]),
        "delete_allowed": bool(row["delete_allowed"]),
        "status": row["status"],
        "last_scan_at": row["last_scan_at"],
        "confirmed_at": row["confirmed_at"],
        "created_at": row["created_at"],
    }


def _validate_root_path(path):
    if not isinstance(path, str) or not path.strip():
        raise HistoryDBError("ROOT_INVALID", "請提供資料夾的完整路徑")
    text = os.path.expandvars(os.path.expanduser(path.strip()))
    if "\0" in text or not os.path.isabs(text):
        raise HistoryDBError("ROOT_INVALID", "資料夾路徑必須是絕對路徑")
    if not os.path.isdir(text):
        raise HistoryDBError("ROOT_INVALID", "資料夾不存在或不是資料夾")
    try:
        os.listdir(text)
    except OSError as exc:
        raise HistoryDBError("ROOT_INVALID", "無法讀取資料夾：%s" % exc)
    real = os.path.realpath(text)
    if real == os.path.dirname(real):
        raise HistoryDBError("ROOT_INVALID", "不能用磁碟根目錄作為歷史來源")
    return real


def add_root(conn, path, source_type="user_added", display_name=None, writable=True):
    """加入候選 root。**不會**標為 authorized，必須使用者確認。"""
    if source_type not in ("ui_output", "user_added"):
        raise HistoryDBError("ROOT_INVALID", "未知的來源類型")
    real = _validate_root_path(path)
    readable = True
    writable = bool(writable) and os.access(real, os.W_OK)
    delete_allowed = writable
    root_id = hashlib.sha256(real.casefold().encode("utf-8")).hexdigest()[:20]
    row = conn.execute("SELECT * FROM history_roots WHERE path_real=?", (real,)).fetchone()
    if row:
        return _root_public(row)
    conn.execute("BEGIN IMMEDIATE")
    try:
        conn.execute(
            "INSERT INTO history_roots(root_id,display_name,path_real,source_type,authorized,"
            "readable,writable,delete_allowed,status,confirmed_at,created_at) "
            "VALUES (?,?,?,?,0,?,?,?, 'active', NULL, ?)",
            (root_id, display_name or os.path.basename(real), real, source_type,
             int(readable), int(writable), int(delete_allowed), now_ms()))
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    return _root_public(conn.execute(
        "SELECT * FROM history_roots WHERE root_id=?", (root_id,)).fetchone())


def confirm_root(conn, root_id, writable=None):
    """使用者明確確認此 root 為歷史圖片來源。"""
    row = conn.execute("SELECT * FROM history_roots WHERE root_id=?", (root_id,)).fetchone()
    if not row:
        raise HistoryDBError("ROOT_NOT_FOUND", "找不到這個來源資料夾")
    real = _validate_root_path(row["path_real"])
    w = os.access(real, os.W_OK) if writable is None else bool(writable)
    conn.execute("BEGIN IMMEDIATE")
    try:
        conn.execute(
            "UPDATE history_roots SET authorized=1, readable=1, writable=?, "
            "delete_allowed=?, status='active', confirmed_at=? WHERE root_id=?",
            (int(w), int(w), now_ms(), root_id))
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    return _root_public(conn.execute(
        "SELECT * FROM history_roots WHERE root_id=?", (root_id,)).fetchone())


def list_roots(conn):
    return [_root_public(r) for r in conn.execute(
        "SELECT * FROM history_roots ORDER BY created_at DESC").fetchall()]


def confirmed_roots(conn):
    return [r for r in list_roots(conn)
            if r["authorized"] and r["readable"] and r["status"] == "active" and r["confirmed_at"]]


def _safe_join(root_real, rel):
    full = os.path.realpath(os.path.join(root_real, *normalize_rel_path(rel).split("/")))
    try:
        inside = os.path.commonpath([root_real, full]) == root_real
    except (OSError, ValueError):
        inside = False
    if not inside or full == root_real:
        raise HistoryDBError("PATH_ESCAPE", "檔案不在授權的來源資料夾內")
    return full


def resolve_image_path(conn, image_id, mark_missing=True):
    """由 image_id 查 DB + 授權 root，算出安全的實際檔案位置。

    回傳 (fullpath, root_row)；找不到／逃逸／非檔案時擲 HistoryDBError。
    """
    row = conn.execute(
        "SELECT i.*, r.path_real AS root_path, r.authorized, r.readable, r.status AS root_status "
        "FROM images i JOIN history_roots r ON r.root_id=i.root_id WHERE i.image_id=?",
        (image_id,)).fetchone()
    if not row:
        raise HistoryDBError("IMAGE_NOT_FOUND", "找不到這筆歷史圖片")
    if not row["authorized"] or not row["readable"] or row["root_status"] != "active":
        raise HistoryDBError("ROOT_UNAUTHORIZED", "這張圖片的來源資料夾尚未授權")
    root_real = os.path.realpath(row["root_path"])
    try:
        full = _safe_join(root_real, row["rel_path"])
    except HistoryDBError:
        raise
    if not os.path.isfile(full):
        if mark_missing:
            try:
                conn.execute("UPDATE images SET status='missing' WHERE image_id=?", (image_id,))
                conn.commit()
            except Exception:
                conn.rollback()
        raise HistoryDBError("IMAGE_MISSING", "圖片暫時找不到，紀錄已保留")
    return full, row


def image_mime(path):
    ext = os.path.splitext(path)[1].lower()
    if ext not in ALLOWED_EXT:
        raise HistoryDBError("TYPE_NOT_ALLOWED", "不支援的圖片格式")
    try:
        with open(path, "rb") as f:
            head = f.read(16)
    except OSError as exc:
        raise HistoryDBError("READ_FAILED", "無法讀取圖片：%s" % exc)
    if head.startswith(b"\x89PNG\r\n\x1a\n"):
        return "image/png"
    if head.startswith(b"\xff\xd8\xff"):
        return "image/jpeg"
    if head.startswith((b"GIF87a", b"GIF89a")):
        return "image/gif"
    if len(head) >= 12 and head[:4] == b"RIFF" and head[8:12] == b"WEBP":
        return "image/webp"
    raise HistoryDBError("TYPE_NOT_ALLOWED", "圖片內容不是支援的格式")


def read_image_bytes(conn, image_id):
    path, row = resolve_image_path(conn, image_id)
    mime = image_mime(path)
    try:
        with open(path, "rb") as f:
            data = f.read()
    except OSError as exc:
        raise HistoryDBError("READ_FAILED", "無法讀取圖片：%s" % exc)
    return data, mime, row


def _stat_fields(path):
    try:
        st = os.stat(path)
    except OSError:
        return {"file_size": None, "mtime_ns": None}
    return {"file_size": int(st.st_size), "mtime_ns": int(st.st_mtime_ns)}


# ── metadata：存在旗標與 PNG 解析 ──────────────────────────────────────────────

def _presence(payload, key, kind=None):
    if key not in payload:
        return 0, None
    value = payload[key]
    if kind == "str" and not isinstance(value, str):
        return 0, None
    if kind == "list" and not isinstance(value, list):
        return 0, None
    if kind == "num" and (isinstance(value, bool) or not isinstance(value, (int, float))):
        return 0, None
    return 1, value


def parse_png_chunks(path):
    """逐 chunk 讀到 IEND，驗證簽章、長度與 CRC；不解碼像素。"""
    result = {"ok": False, "texts": {}, "error": "", "iend": False}
    try:
        with open(path, "rb") as f:
            sig = f.read(8)
            if sig != b"\x89PNG\r\n\x1a\n":
                result["error"] = "不是有效的 PNG 檔"
                return result
            while True:
                head = f.read(8)
                if len(head) < 8:
                    result["error"] = "PNG 被截斷"
                    return result
                length = int.from_bytes(head[:4], "big")
                ctype = head[4:8]
                if length > 32 * 1024 * 1024:
                    result["error"] = "PNG chunk 過大"
                    return result
                data = f.read(length)
                crc_bytes = f.read(4)
                if len(data) < length or len(crc_bytes) < 4:
                    result["error"] = "PNG 被截斷"
                    return result
                want = int.from_bytes(crc_bytes, "big")
                got = zlib.crc32(ctype + data) & 0xFFFFFFFF
                if want != got:
                    result["error"] = "PNG chunk CRC 錯誤"
                    return result
                if ctype in (b"tEXt", b"zTXt", b"iTXt") and b"\0" in data:
                    key, rest = data.split(b"\0", 1)
                    try:
                        keyword = key.decode("latin-1")
                    except Exception:
                        keyword = ""
                    text = ""
                    try:
                        if ctype == b"tEXt":
                            text = rest.decode("latin-1")
                        elif ctype == b"zTXt":
                            if rest[:1] == b"\0" and len(rest) > 1:
                                text = zlib.decompress(rest[1:]).decode("latin-1")
                        else:
                            # iTXt: flag, method, language\0, translated\0, text
                            if len(rest) >= 2:
                                flag, method = rest[0], rest[1]
                                tail = rest[2:]
                                parts = tail.split(b"\0", 2)
                                if len(parts) == 3:
                                    raw = parts[2]
                                    if flag == 1 and method == 0:
                                        raw = zlib.decompress(raw)
                                    text = raw.decode("utf-8", "replace")
                    except Exception:
                        text = ""
                    if keyword:
                        result["texts"][keyword] = text
                if ctype == b"IEND":
                    result["iend"] = True
                    result["ok"] = True
                    return result
    except OSError as exc:
        result["error"] = "讀取 PNG 失敗：%s" % exc
        return result


def _graph_nodes(graph):
    if not isinstance(graph, dict):
        return {}
    return {str(k): v for k, v in graph.items() if isinstance(v, dict)}


def _node_input(node, key):
    inputs = node.get("inputs") if isinstance(node, dict) else None
    return inputs.get(key) if isinstance(inputs, dict) else None


def _resolve_value(nodes, node_id, key, depth=0):
    """解析 widget 值：可能是常值，也可能是 ['node_id', slot] 指向另一節點的常值。"""
    if depth > 8:
        return None
    node = nodes.get(str(node_id))
    if not isinstance(node, dict):
        return None
    val = _node_input(node, key)
    if isinstance(val, list) and len(val) >= 1 and isinstance(val[0], (str, int)):
        ref = nodes.get(str(val[0]))
        if not ref:
            return None
        for candidate in ("value", "seed", "steps", "cfg", "width", "height",
                          "batch_size", "text", "ckpt_name", "sampler_name", "scheduler"):
            if candidate in (ref.get("inputs") or {}):
                return (ref.get("inputs") or {})[candidate]
        return None
    return val


def parse_prompt_graph(graph):
    """依 class_type 與連線解析 ComfyUI API graph，不假設固定節點 id。

    回傳 {ok, fields:{prompt, neg, ckpt, width, height, batch_size, seed,
    steps, cfg, sampler, scheduler, loras:[{name,strength_model,strength_clip}]}}。
    loras 的順序依 model 鏈（CheckpointLoaderSimple → LoraLoader…→ KSampler）。
    """
    nodes = _graph_nodes(graph)
    out = {"ok": False, "fields": {}, "error": ""}
    if not nodes:
        out["error"] = "空的 prompt graph"
        return out

    samplers = [nid for nid, n in nodes.items() if n.get("class_type") == "KSampler"]
    if not samplers:
        out["error"] = "找不到 KSampler 節點"
        return out
    # 有多個 KSampler 時取最後一個（id 排序），仍不假設固定 id
    sampler_id = sorted(samplers)[-1]
    sampler = nodes[sampler_id]

    pos_link = _node_input(sampler, "positive")
    neg_link = _node_input(sampler, "negative")
    pos_node = nodes.get(str(pos_link[0])) if isinstance(pos_link, list) and pos_link else None
    neg_node = nodes.get(str(neg_link[0])) if isinstance(neg_link, list) and neg_link else None
    fields = {}
    if pos_node and pos_node.get("class_type") == "CLIPTextEncode":
        t = _node_input(pos_node, "text")
        fields["prompt"] = t if isinstance(t, str) else ""
    if neg_node and neg_node.get("class_type") == "CLIPTextEncode":
        t = _node_input(neg_node, "text")
        fields["neg"] = t if isinstance(t, str) else ""

    for nid, n in nodes.items():
        ct = n.get("class_type")
        if ct == "CheckpointLoaderSimple":
            v = _node_input(n, "ckpt_name")
            if isinstance(v, str):
                fields["ckpt"] = v
        elif ct in ("EmptyLatentImage", "EmptySD3LatentImage"):
            for src, dst in (("width", "width"), ("height", "height"), ("batch_size", "batch_size")):
                v = _resolve_value(nodes, nid, src)
                if isinstance(v, (int, float)) and not isinstance(v, bool):
                    fields[dst] = int(v)

    for key in ("seed", "steps", "cfg", "sampler_name", "scheduler"):
        v = _resolve_value(nodes, sampler_id, key)
        if v is not None:
            fields["seed" if key == "seed" else
                   "steps" if key == "steps" else
                   "cfg" if key == "cfg" else
                   "sampler" if key == "sampler_name" else "scheduler"] = v

    # 沿 KSampler.model 往前追 LoraLoader 鏈，決定順序與權重
    loras = []
    seen = set()
    cur = _node_input(sampler, "model")
    depth = 0
    while isinstance(cur, list) and cur and depth < 64:
        nid = str(cur[0])
        node = nodes.get(nid)
        if not node or nid in seen:
            break
        seen.add(nid)
        if node.get("class_type") == "LoraLoader":
            name = _resolve_value(nodes, nid, "lora_name")
            sm = _resolve_value(nodes, nid, "strength_model")
            sc = _resolve_value(nodes, nid, "strength_clip")
            loras.append({
                "name": name if isinstance(name, str) else "",
                "strength_model": sm if isinstance(sm, (int, float)) else 1.0,
                "strength_clip": sc if isinstance(sc, (int, float)) else 1.0,
            })
            cur = _node_input(node, "model")
        else:
            break
        depth += 1
    loras.reverse()                      # 由 Checkpoint 端到 KSampler 端
    fields["loras"] = loras

    out["ok"] = True
    out["fields"] = fields
    return out


def parse_png_metadata(path):
    """可選的純標準庫 PNG prompt graph 解析；任何失敗都回 ok:False，不拋出。"""
    chunks = parse_png_chunks(path)
    if not chunks["ok"]:
        return {"ok": False, "meta_source": "unparsed", "fields": {},
                "error": chunks["error"], "raw_graph": None}
    text = chunks["texts"].get("prompt")
    if not text:
        return {"ok": False, "meta_source": "unparsed", "fields": {},
                "error": "PNG 沒有 prompt metadata", "raw_graph": None}
    try:
        graph = json.loads(text)
    except Exception as exc:
        return {"ok": False, "meta_source": "unparsed", "fields": {},
                "error": "prompt metadata 不是有效 JSON：%s" % exc, "raw_graph": None}
    parsed = parse_prompt_graph(graph)
    if not parsed["ok"]:
        return {"ok": False, "meta_source": "unparsed", "fields": {},
                "error": parsed["error"], "raw_graph": graph}
    return {"ok": True, "meta_source": "png_prompt_graph", "fields": parsed["fields"],
            "error": "", "raw_graph": graph}


def _fill_generation(conn, image_id, values, meta_source, raw_graph_json=None):
    """填入 generation 缺欄位；可信 source 绝不覆寫。回傳是否真的寫入。"""
    row = conn.execute("SELECT meta_source FROM generation WHERE image_id=?", (image_id,)).fetchone()
    if row and row["meta_source"] in TRUSTED_META:
        return False
    if not row:
        conn.execute(
            "INSERT INTO generation(image_id,generation_id,prompt,prompt_present,neg,neg_present,"
            "extra_raw,extra_present,sel_json,sel_present,prompt_model_json,seed,steps,cfg,"
            "sampler,scheduler,ckpt,width,height,batch_size,loras_json,loras_present,"
            "meta_source,raw_graph_json,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
            (image_id, str(values.get("generation_id") or ""),
             values.get("prompt"), int(values.get("prompt_present", 0)),
             values.get("neg"), int(values.get("neg_present", 0)),
             values.get("extra_raw"), int(values.get("extra_present", 0)),
             values.get("sel_json"), int(values.get("sel_present", 0)),
             values.get("prompt_model_json"), values.get("seed"), values.get("steps"),
             values.get("cfg"), values.get("sampler"), values.get("scheduler"),
             values.get("ckpt"), values.get("width"), values.get("height"),
             values.get("batch_size"), values.get("loras_json"),
             int(values.get("loras_present", 0)), meta_source, raw_graph_json, now_ms()))
        return True
    # 既有列：只補 presence=0 或值為 NULL 的欄位
    sets, args = [], []
    mapping = {
        "prompt": "prompt_present", "neg": "neg_present", "extra_raw": "extra_present",
        "sel_json": "sel_present", "loras_json": "loras_present",
    }
    for col in ("seed", "steps", "cfg", "sampler", "scheduler", "ckpt", "width", "height", "batch_size"):
        if values.get(col) is not None:
            sets.append("%s=COALESCE(%s,?)" % (col, col))
            args.append(values[col])
    for col, flag in mapping.items():
        if col in values and values[col] is not None:
            sets.append("%s=CASE WHEN %s=0 THEN ? ELSE %s END" % (col, flag, col))
            args.append(values[col])
            sets.append("%s=CASE WHEN %s=0 THEN 1 ELSE %s END" % (flag, flag, flag))
    if sets:
        args.append(image_id)
        conn.execute("UPDATE generation SET " + ",".join(sets) + " WHERE image_id=?", args)
        return True
    return False


# ── ingestion ────────────────────────────────────────────────────────────────

# 生成尺寸的上限：超過這個值的尺寸不視為有效尺寸，避免把異常值寫進資料庫。
MAX_DIMENSION = 65536


def _dimension(value):
    """尺寸只接受 1～MAX_DIMENSION 的整數；其他型別或非正值一律視為「沒有尺寸」。

    回傳 None 代表不寫入；呼叫端不可把缺值當成 0 或猜一個尺寸。
    NaN／±Infinity 也要視為「沒有尺寸」：int() 對它們會拋例外，
    必須在轉換前先擋掉，否則整個 ingest 會被一個壞數值弄失敗。
    """
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        return None
    if isinstance(value, float) and not math.isfinite(value):
        return None
    n = int(value)
    if n != value or n <= 0 or n > MAX_DIMENSION:
        return None
    return n


def _payload_values(payload):
    gen_id = str(payload.get("generation_id") or "").strip()
    if not gen_id:
        raise HistoryDBError("GENERATION_ID_INVALID", "缺少 generation_id")
    pp, prompt = _presence(payload, "prompt", "str")
    np, neg = _presence(payload, "neg", "str")
    ep, extra = _presence(payload, "extra", "str")
    sp, sel = _presence(payload, "sel", "list")
    lp, loras = _presence(payload, "loras", "list")
    mp, pmodel = _presence(payload, "prompt_model", "dict")
    if mp and not isinstance(pmodel, dict):
        mp, pmodel = 0, None
    values = {
        "generation_id": gen_id,
        "prompt": prompt, "prompt_present": pp,
        "neg": neg, "neg_present": np,
        "extra_raw": extra, "extra_present": ep,
        "sel_json": json.dumps(sel, ensure_ascii=False) if sp else None, "sel_present": sp,
        "prompt_model_json": json.dumps(pmodel, ensure_ascii=False) if mp else None,
        "loras_json": json.dumps(loras, ensure_ascii=False) if lp else None, "loras_present": lp,
    }
    for key in ("seed", "steps", "cfg", "batch_size"):
        p, v = _presence(payload, key, "num")
        values[key] = v if p else None
    # 尺寸：正式欄位是 width/height；w/h 只是舊版前端 payload 的相容別名。
    # 兩者都沒有、或值不合法時一律當成沒有尺寸，不可寫入錯誤寬高。
    for key, alias in (("width", "w"), ("height", "h")):
        p, v = _presence(payload, key, "num")
        if not p:
            p, v = _presence(payload, alias, "num")
        values[key] = _dimension(v) if p else None
    for key in ("ckpt", "sampler", "scheduler"):
        p, v = _presence(payload, key, "str")
        values[key] = v if p else None
    return values


def _candidate_location(conn, filename, subfolder, typ, roots):
    """只接受已確認 roots；檔案存在於多個 root 時回 ambiguous，绝不猜。"""
    try:
        rel = normalize_rel_path(os.path.join(subfolder or "", filename))
    except HistoryDBError:
        return None, "invalid"
    hits = []
    for root in roots:
        try:
            full = _safe_join(root["path"], rel)
        except HistoryDBError:
            continue
        if os.path.isfile(full):
            hits.append((root, rel, full))
    if len(hits) == 1:
        return hits[0], ""
    if len(hits) > 1:
        return None, "ambiguous"
    return None, "missing"


def _upsert_pending(conn, gen_id, payload, reason):
    now = now_ms()
    conn.execute(
        "INSERT INTO pending_ingest(generation_id,payload_json,reason,status,attempts,created_at,updated_at) "
        "VALUES (?,?,?,'pending',0,?,?) ON CONFLICT(generation_id) DO UPDATE SET "
        "payload_json=excluded.payload_json, reason=excluded.reason, status='pending', "
        "updated_at=excluded.updated_at",
        (gen_id, json.dumps(payload, ensure_ascii=False), reason, now, now))


def ingest(conn, payload):
    """生成完成寫入。所有 images/generation 在同一 transaction；COMMIT 才算入庫。

    回傳 {status:'indexed'|'pending_root', generation_id, image_ids:[], warnings:[], reason}
    """
    values = _payload_values(payload)
    gen_id = values["generation_id"]
    images = payload.get("images") or []
    if not isinstance(images, list) or not images:
        raise HistoryDBError("IMAGES_INVALID", "沒有可寫入的圖片清單")

    roots = confirmed_roots(conn)
    located = []
    warnings = []
    for img in images:
        if not isinstance(img, dict):
            warnings.append("invalid")
            continue
        hit, why = _candidate_location(conn, str(img.get("filename") or ""),
                                       str(img.get("subfolder") or ""),
                                       str(img.get("type") or "output"), roots)
        if hit:
            located.append((img, hit))
        else:
            warnings.append(why)
    # root 未確認、檔案 ambiguous／不存在、或任何一張無法定位 → 寫 pending，不猜路徑
    if not roots or len(located) != len(images):
        conn.execute("BEGIN IMMEDIATE")
        try:
            _upsert_pending(conn, gen_id, payload, "root_unknown")
            conn.commit()
        except Exception:
            conn.rollback()
            raise
        return {"status": "pending_root", "generation_id": gen_id,
                "image_ids": [], "warnings": warnings, "reason": "root_unknown"}

    conn.execute("BEGIN IMMEDIATE")
    try:
        image_ids = []
        for img, (root, rel, full) in located:
            typ = str(img.get("type") or "output")
            key = location_key(root["root_id"], rel, typ)
            existing = conn.execute(
                "SELECT image_id FROM images WHERE location_key=?", (key,)).fetchone()
            stat = _stat_fields(full)
            if existing:
                image_id = existing["image_id"]
                # 舊掃描列沒有尺寸：只在欄位仍是 NULL 時補上，不覆寫既有值
                conn.execute(
                    "UPDATE images SET file_size=?, mtime_ns=?, "
                    "width=COALESCE(width,?), height=COALESCE(height,?), "
                    "status=CASE WHEN status IN ('missing','offline') THEN 'ok' ELSE status END "
                    "WHERE image_id=?",
                    (stat["file_size"], stat["mtime_ns"],
                     values.get("width"), values.get("height"), image_id))
            else:
                image_id = hashlib.sha256(
                    (key + "|" + str(now_ms()) + "|" + os.urandom(8).hex()).encode()).hexdigest()[:24]
                conn.execute(
                    "INSERT INTO images(image_id,root_id,rel_path,location_key,filename,file_size,"
                    "mtime_ns,width,height,format,created_at,indexed_at,status,meta_level) "
                    "VALUES (?,?,?,?,?,?,?,?,?,?,?,?, 'ok', 'partial')",
                    (image_id, root["root_id"], rel, key, str(img.get("filename") or ""),
                     stat["file_size"], stat["mtime_ns"], values.get("width"),
                     values.get("height"), None, _created_at_ms(payload.get("at")), now_ms()))
                conn.execute(
                    "INSERT INTO user_meta(image_id,favorite,hidden,tags_json,note,version,updated_at) "
                    "VALUES (?,0,0,'[]','',0,?)", (image_id, now_ms()))
            values["generation_id"] = gen_id
            _fill_generation(conn, image_id, values, "ui_ingest")
            image_ids.append(image_id)
        conn.execute(
            "INSERT INTO pending_ingest(generation_id,payload_json,reason,status,attempts,created_at,updated_at) "
            "VALUES (?,?, 'root_unknown','indexed',0,?,?) ON CONFLICT(generation_id) DO UPDATE SET "
            "status='indexed', updated_at=excluded.updated_at",
            (gen_id, json.dumps(payload, ensure_ascii=False), now_ms(), now_ms()))
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    return {"status": "indexed", "generation_id": gen_id, "image_ids": image_ids,
            "warnings": [], "reason": ""}


def pending_stats(conn):
    rows = conn.execute(
        "SELECT status, COUNT(*) AS n FROM pending_ingest GROUP BY status").fetchall()
    return {r["status"]: int(r["n"]) for r in rows}


def retry_pending(conn, generation_id=None, limit=20):
    """重播 pending；使用原 generation_id，location_key 去重。"""
    if generation_id:
        rows = conn.execute(
            "SELECT * FROM pending_ingest WHERE generation_id=? AND status='pending'",
            (generation_id,)).fetchall()
    else:
        rows = conn.execute(
            "SELECT * FROM pending_ingest WHERE status='pending' ORDER BY created_at LIMIT ?",
            (limit,)).fetchall()
    result = {"attempted": 0, "indexed": 0, "still_pending": 0, "failed": 0, "items": []}
    for row in rows:
        try:
            payload = json.loads(row["payload_json"])
        except Exception:
            payload = None
        attempts = int(row["attempts"]) + 1
        status = "failed" if attempts >= MAX_RETRIES else "pending"
        if payload is not None:
            try:
                out = ingest(conn, payload)
                if out["status"] == "indexed":
                    status = "indexed"
            except HistoryDBError:
                status = "failed" if attempts >= MAX_RETRIES else "pending"
            except Exception:
                status = "failed" if attempts >= MAX_RETRIES else "pending"
        conn.execute("BEGIN IMMEDIATE")
        try:
            conn.execute(
                "UPDATE pending_ingest SET status=?, attempts=?, updated_at=? WHERE generation_id=?",
                (status, attempts, now_ms(), row["generation_id"]))
            conn.commit()
        except Exception:
            conn.rollback()
            raise
        result["attempted"] += 1
        result["indexed" if status == "indexed" else
               "failed" if status == "failed" else "still_pending"] += 1
        result["items"].append({"generation_id": row["generation_id"], "status": status,
                                "attempts": attempts})
    return result


# ── 列表與詳情 ───────────────────────────────────────────────────────────────

def _decode(value, default):
    if value is None:
        return default
    try:
        return json.loads(value)
    except Exception:
        return default


def _tokenize_prompt_for_category_apply(prompt):
    """保守切分正向 prompt：只依逗號與 CR/LF，保留原文、順序與重複，不解析權重。"""
    if not isinstance(prompt, str):
        return None
    tokens = [{"t": part.strip(), "w": 1}
              for part in re.split(r"[,\r\n]+", prompt) if part.strip()]
    return tokens or None


def _category_apply_data(row):
    """回傳 (category_apply_source, category_apply_sel)；推定資料永不寫回 sel。"""
    keys = row.keys() if hasattr(row, "keys") else ()
    sel_present = int(row["sel_present"]) if "sel_present" in keys else 0
    if sel_present == 1:
        original = _decode(row["sel_json"] if "sel_json" in keys else None, None)
        # 有效空陣列也是原始資料；格式損壞時標 unavailable，绝不回退推定。
        # 原始資料仍只從 item.sel 取得，專用欄位保持 null。
        return ("original", []) if isinstance(original, list) else ("unavailable", [])
    # sel_present=0 但 sel_json 有殘留內容代表資料不一致；不可重建或啟用完整還原。
    if "sel_json" in keys and row["sel_json"] is not None:
        return "unavailable", []
    if ("meta_source" not in keys or row["meta_source"] != "png_prompt_graph"
            or "prompt_present" not in keys or int(row["prompt_present"] or 0) != 1
            or "prompt" not in keys or not isinstance(row["prompt"], str)
            or not row["prompt"].strip()):
        return "unavailable", []
    try:
        tokens = _tokenize_prompt_for_category_apply(row["prompt"])
    except Exception:
        return "unavailable", []
    if not tokens:
        return "unavailable", []
    return "reconstructed", tokens


def _row_item(row):
    ca_source, ca_sel = _category_apply_data(row)
    sel_present = int(row["sel_present"]) if "sel_present" in row.keys() else 0
    # presence flag 才是原始快照是否存在的依據；不一致的殘留 JSON 不可輸出成完整 sel。
    sel_value = _decode(row["sel_json"] if "sel_json" in row.keys() else None, None) if sel_present == 1 else None
    return {
        "image_id": row["image_id"],
        "url": "/api/history/image/" + row["image_id"],
        "filename": row["filename"],
        # images 可能是舊掃描列（沒有尺寸）；此時用 generation 的寬高，
        # 避免歷史卡顯示 ?×?、燈箱顯示 null×null。
        "w": row["width"] if row["width"] is not None else row["gen_width"],
        "h": row["height"] if row["height"] is not None else row["gen_height"],
        "seed": row["seed"],
        "at": row["created_at_ms"] if "created_at_ms" in row.keys() else row["created_at"],
        "indexed_at": row["indexed_at"],
        "status": row["status"],
        "meta_level": row["meta_level"],
        "meta_source": row["meta_source"] if "meta_source" in row.keys() else "",
        "prompt": row["prompt"] if "prompt" in row.keys() else None,
        "prompt_present": int(row["prompt_present"]) if "prompt_present" in row.keys() else 0,
        "neg": row["neg"] if "neg" in row.keys() else None,
        "neg_present": int(row["neg_present"]) if "neg_present" in row.keys() else 0,
        "extra": row["extra_raw"] if "extra_raw" in row.keys() else None,
        "extra_present": int(row["extra_present"]) if "extra_present" in row.keys() else 0,
        "sel": sel_value,
        "sel_present": sel_present,
        "loras": _decode(row["loras_json"] if "loras_json" in row.keys() else None, None),
        "loras_present": int(row["loras_present"]) if "loras_present" in row.keys() else 0,
        "ckpt": row["ckpt"] if "ckpt" in row.keys() else None,
        "steps": row["steps"] if "steps" in row.keys() else None,
        "cfg": row["cfg"] if "cfg" in row.keys() else None,
        "sampler": row["sampler"] if "sampler" in row.keys() else None,
        "favorite": int(row["favorite"]) if "favorite" in row.keys() else 0,
        "category_apply_source": ca_source,
        "category_apply_sel": ca_sel if ca_sel else None,
    }


# 排序、cursor 比較、nextCursor 與 API at 共用同一個標準化毫秒值。
# 奈秒量級才除以 NS_PER_MS；其餘值原樣保留（異常值由獨立 migration 工具阻擋）。
_CREATED_MS_SQL = (
    "CASE WHEN i.created_at BETWEEN %d AND %d "
    "THEN CAST(i.created_at / %d AS INTEGER) ELSE i.created_at END"
    % (NS_MIN, NS_MAX, NS_PER_MS)
)

_SELECT = """
  SELECT i.*, g.prompt, g.prompt_present, g.neg, g.neg_present, g.extra_raw, g.extra_present,
         g.sel_json, g.sel_present, g.loras_json, g.loras_present, g.meta_source,
         g.ckpt, g.steps, g.cfg, g.sampler, g.seed,
         g.width AS gen_width, g.height AS gen_height,
         COALESCE(m.favorite,0) AS favorite,
         """ + _CREATED_MS_SQL + """ AS created_at_ms
  FROM images i
  LEFT JOIN generation g ON g.image_id=i.image_id
  LEFT JOIN user_meta m ON m.image_id=i.image_id
"""


def _history_search_term(q):
    """把查詢字串整理成搜尋用關鍵字：去頭尾空白、上限 200 字；空白等同不搜尋。"""
    return str(q or "").strip()[:200]


def _escape_like(text):
    """把 LIKE 萬用字元轉義，讓關鍵字保持字面意義（配合 ESCAPE '\\'）。"""
    return (text.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_"))


def list_images(conn, limit=30, cursor=None, q="", favorite=None):
    """分頁列表。cursor = 'created_at|image_id'；只回一般可見狀態。"""
    limit = max(1, min(int(limit or 30), 100))
    where = ["i.status IN ('ok','duplicate')"]
    args = []
    if cursor:
        try:
            c_at, c_id = str(cursor).split("|", 1)
            # 舊 cursor 可能帶未標準化的奈秒值；用同一套規則轉成毫秒再比較。
            c_ms = _created_at_ms(int(c_at))
            where.append("(" + _CREATED_MS_SQL + " < ? OR (" + _CREATED_MS_SQL +
                         " = ? AND i.image_id < ?))")
            args.extend([c_ms, c_ms, c_id])
        except Exception:
            pass
    if q:
        # 關鍵字是「字面」搜尋：% _ \ 不可當成 LIKE 萬用字元，否則搜尋 "50%" 會命中 "500"。
        where.append("(i.filename LIKE ? ESCAPE '\\' OR COALESCE(g.prompt,'') LIKE ? ESCAPE '\\' "
                     "OR COALESCE(g.extra_raw,'') LIKE ? ESCAPE '\\')")
        like = "%" + _escape_like(_history_search_term(q)) + "%"
        args.extend([like, like, like])
    if favorite is True:
        where.append("COALESCE(m.favorite,0)=1")
    elif favorite is False:
        where.append("COALESCE(m.favorite,0)=0")
    sql = _SELECT + " WHERE " + " AND ".join(where) + \
          " ORDER BY " + _CREATED_MS_SQL + " DESC, i.image_id DESC LIMIT ?"
    args.append(limit + 1)
    rows = conn.execute(sql, args).fetchall()
    more = len(rows) > limit
    rows = rows[:limit]
    items = [_row_item(r) for r in rows]
    next_cursor = None
    if more and rows:
        last = rows[-1]
        next_cursor = "%d|%s" % (last["created_at_ms"], last["image_id"])
    return {"items": items, "nextCursor": next_cursor, "count": len(items)}


def get_image_detail(conn, image_id):
    row = conn.execute(_SELECT + " WHERE i.image_id=?", (image_id,)).fetchone()
    if not row:
        return None
    item = _row_item(row)
    meta = conn.execute("SELECT * FROM user_meta WHERE image_id=?", (image_id,)).fetchone()
    item["user_meta"] = ({"favorite": int(meta["favorite"]), "hidden": int(meta["hidden"]),
                          "tags": _decode(meta["tags_json"], []), "note": meta["note"],
                          "version": int(meta["version"])} if meta else None)
    gen_row = conn.execute(
        "SELECT generation_id FROM generation WHERE image_id=?", (image_id,)).fetchone()
    item["generation_id"] = gen_row[0] if gen_row else None
    return item


def history_status(conn):
    counts = {}
    for table in ("images", "generation", "user_meta", "pending_ingest", "history_roots"):
        counts[table] = int(conn.execute("SELECT COUNT(*) FROM %s" % table).fetchone()[0])
    statuses = {r[0]: int(r[1]) for r in conn.execute(
        "SELECT status, COUNT(*) FROM images GROUP BY status").fetchall()}
    return {"ok": True, "schemaVersion": SCHEMA_VERSION, "counts": counts,
            "statuses": statuses, "pending": pending_stats(conn),
            "integrity": integrity_check(conn),
            "migration": get_app_state(conn, "history_migration"),
            "roots": list_roots(conn)}


# ── user_meta 與生命週期 ──────────────────────────────────────────────────────

_USER_FIELDS = ("favorite", "hidden", "tags_json", "note", "source_label")


def get_user_meta(conn, image_id):
    row = conn.execute("SELECT * FROM user_meta WHERE image_id=?", (image_id,)).fetchone()
    if not row:
        return None
    return {"favorite": int(row["favorite"]), "hidden": int(row["hidden"]),
            "tags": _decode(row["tags_json"], []), "note": row["note"],
            "source_label": row["source_label"], "version": int(row["version"]),
            "updated_at": int(row["updated_at"])}


def set_user_meta(conn, image_id, fields, expected_version=None):
    """只改 user_meta；樂觀 version。不影響 status、generation 或 rescan。"""
    if not isinstance(fields, dict):
        raise HistoryDBError("USER_META_INVALID", "使用者標記格式不正確")
    row = conn.execute("SELECT * FROM user_meta WHERE image_id=?", (image_id,)).fetchone()
    if not row:
        raise HistoryDBError("IMAGE_NOT_FOUND", "找不到這筆歷史圖片")
    if expected_version is not None and int(row["version"]) != int(expected_version):
        raise HistoryDBError("VERSION_CONFLICT", "這筆紀錄剛被其他視窗更新，請重新載入再試")
    sets, args = [], []
    if "favorite" in fields:
        sets.append("favorite=?")
        args.append(1 if fields["favorite"] else 0)
    if "hidden" in fields:
        sets.append("hidden=?")
        args.append(1 if fields["hidden"] else 0)
    if "tags" in fields:
        val = fields["tags"]
        if not isinstance(val, list):
            raise HistoryDBError("USER_META_INVALID", "標籤必須是陣列")
        sets.append("tags_json=?")
        args.append(json.dumps(val, ensure_ascii=False))
    if "note" in fields:
        if not isinstance(fields["note"], str):
            raise HistoryDBError("USER_META_INVALID", "備註必須是文字")
        sets.append("note=?")
        args.append(fields["note"][:5000])
    if "source_label" in fields:
        sets.append("source_label=?")
        args.append(None if fields["source_label"] is None else str(fields["source_label"])[:200])
    conn.execute("BEGIN IMMEDIATE")
    try:
        if sets:
            sets.append("version=version+1")
            sets.append("updated_at=?")
            args.append(now_ms())
            args.append(image_id)
            conn.execute("UPDATE user_meta SET " + ",".join(sets) + " WHERE image_id=?", args)
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    return get_user_meta(conn, image_id)


def reset_user_meta(conn, image_id):
    """明確独立操作：清除收藏／標籤／備註。不與 remove/delete/rescan 混用。"""
    conn.execute("BEGIN IMMEDIATE")
    try:
        conn.execute(
            "UPDATE user_meta SET favorite=0, hidden=0, tags_json='[]', note='', "
            "source_label=NULL, version=version+1, updated_at=? WHERE image_id=?",
            (now_ms(), image_id))
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    return get_user_meta(conn, image_id)


def set_status(conn, image_id, status):
    if status not in IMAGE_STATUS:
        raise HistoryDBError("STATUS_INVALID", "未知的圖片狀態")
    conn.execute("BEGIN IMMEDIATE")
    try:
        cur = conn.execute("UPDATE images SET status=? WHERE image_id=?", (status, image_id))
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    if cur.rowcount == 0:
        raise HistoryDBError("IMAGE_NOT_FOUND", "找不到這筆歷史圖片")


def remove_image(conn, image_id):
    """soft remove：只隱藏索引，保留圖片紀錄、generation 與 user_meta。"""
    set_status(conn, image_id, "removed")


def mark_missing(conn, image_id):
    set_status(conn, image_id, "missing")


def mark_deleted(conn, image_id):
    """實體刪除成功後才呼叫；DB 標 deleted，user_meta 仍保留。"""
    set_status(conn, image_id, "deleted")


# ── rescan ───────────────────────────────────────────────────────────────────

def _raise_walk_error(err):
    """os.walk 預設忽略遍歷錯誤；這裡改為向外拋出，避免部分掃描被當成完整結果。"""
    raise err


def _iter_root_files(root_real):
    """完整遞迴列舉 root 下檔案；不跟隨 symlink/junction 逃出授權 root。

    os.walk(followlinks=False) 不會跟隨 symlink，但 Windows junction 仍可能出現在
    dirnames；這裡對每個目錄做 realpath/commonpath 檢查後才保留，逃逸者直接跳過。
    任何子目錄列舉錯誤都透過 onerror 往外傳，讓 rescan 放棄該 root 的本輪結果。
    """
    for dirpath, dirnames, filenames in os.walk(
            root_real, followlinks=False, onerror=_raise_walk_error):
        safe_dirs = []
        for name in dirnames:
            p = os.path.join(dirpath, name)
            try:
                real = os.path.realpath(p)
                inside = os.path.commonpath([root_real, real]) == root_real and real != root_real
            except (OSError, ValueError):
                inside = False
            if inside:
                safe_dirs.append(name)
        dirnames[:] = safe_dirs
        for name in filenames:
            yield dirpath, name


def rescan(conn, root_id=None, batch=None, parse_metadata=True):
    """完整重新索引授權且 active 的 root（含所有子資料夾）。

    batch 參數保留相容性但不再截斷：舊版只掃 os.listdir() 的前 200 項，
    導致後面的圖片永遠掃不到。現在先完整列舉，再對每個檔案做既有路徑安全檢查；
    missing 只套用在「完整清單中找不到」的既有紀錄，避免誤標尚未掃到的檔案。
    不刪圖、不碰 user_meta、不覆蓋可信 metadata。
    """
    roots = confirmed_roots(conn)
    if root_id:
        roots = [r for r in roots if r["root_id"] == root_id]
    result = {"roots": len(roots), "scanned": 0, "added": 0, "updated": 0,
              "missing": 0, "parsed": 0, "unparsed": 0, "skipped": 0}
    for root in roots:
        root_real = os.path.realpath(root["path"])
        found_keys = set()
        try:
            entries = list(_iter_root_files(root_real))
        except OSError:
            result["skipped"] += 1
            continue
        for dirpath, name in entries:
            if os.path.splitext(name)[1].lower() not in ALLOWED_EXT:
                continue
            full = os.path.join(dirpath, name)
            try:
                rel = normalize_rel_path(os.path.relpath(full, root_real))
                safe = _safe_join(root_real, rel)
            except (HistoryDBError, ValueError):
                result["skipped"] += 1
                continue
            if not os.path.isfile(safe):
                continue
            key = location_key(root["root_id"], rel, "output")
            found_keys.add(key)
            stat = _stat_fields(safe)
            conn.execute("BEGIN IMMEDIATE")
            try:
                row = conn.execute("SELECT * FROM images WHERE location_key=?", (key,)).fetchone()
                if row:
                    conn.execute(
                        "UPDATE images SET file_size=?, mtime_ns=?, status=CASE WHEN status IN "
                        "('missing','offline') THEN 'ok' ELSE status END WHERE image_id=?",
                        (stat["file_size"], stat["mtime_ns"], row["image_id"]))
                    result["updated"] += 1
                    image_id = row["image_id"]
                    has_gen = bool(conn.execute(
                        "SELECT 1 FROM generation WHERE image_id=?", (image_id,)).fetchone())
                else:
                    image_id = hashlib.sha256(
                        (key + "|" + os.urandom(8).hex()).encode()).hexdigest()[:24]
                    conn.execute(
                        "INSERT INTO images(image_id,root_id,rel_path,location_key,filename,file_size,"
                        "mtime_ns,created_at,indexed_at,status,meta_level) "
                        "VALUES (?,?,?,?,?,?,?,?,?,'ok','none')",
                        (image_id, root["root_id"], rel, key, name, stat["file_size"],
                         stat["mtime_ns"], _created_at_ms(stat["mtime_ns"]), now_ms()))
                    conn.execute(
                        "INSERT INTO user_meta(image_id,favorite,hidden,tags_json,note,version,updated_at) "
                        "VALUES (?,0,0,'[]','',0,?)", (image_id, now_ms()))
                    has_gen = False
                    result["added"] += 1
                result["scanned"] += 1
                conn.commit()
            except Exception:
                conn.rollback()
                result["skipped"] += 1
                continue

            if not has_gen:
                parsed = parse_png_metadata(safe) if parse_metadata else {
                    "ok": False, "meta_source": "unparsed", "fields": {}, "raw_graph": None}
                values = {}
                if parsed["ok"]:
                    f = parsed["fields"]
                    values = {
                        "prompt": f.get("prompt"), "prompt_present": 1 if "prompt" in f else 0,
                        "neg": f.get("neg"), "neg_present": 1 if "neg" in f else 0,
                        "ckpt": f.get("ckpt"), "sampler": f.get("sampler"),
                        "scheduler": f.get("scheduler"), "seed": f.get("seed"),
                        "steps": f.get("steps"), "cfg": f.get("cfg"),
                        "width": f.get("width"), "height": f.get("height"),
                        "batch_size": f.get("batch_size"),
                        "loras": f.get("loras") or [], "loras_present": 1,
                    }
                conn.execute("BEGIN IMMEDIATE")
                try:
                    _fill_generation(conn, image_id, values, parsed["meta_source"],
                                     json.dumps(parsed["raw_graph"], ensure_ascii=False)
                                     if parsed["raw_graph"] is not None else None)
                    conn.execute(
                        "UPDATE images SET meta_level=? WHERE image_id=?",
                        ("partial" if parsed["ok"] else "none", image_id))
                    conn.commit()
                    result["parsed" if parsed["ok"] else "unparsed"] += 1
                except Exception:
                    conn.rollback()
                    result["unparsed"] += 1
        # 只在完整清單中找不到的既有紀錄才標 missing（不刪、不碰 user_meta）
        rows = conn.execute(
            "SELECT image_id, location_key, rel_path FROM images "
            "WHERE root_id=? AND status IN ('ok','duplicate')",
            (root["root_id"],)).fetchall()
        for row in rows:
            if row["location_key"] in found_keys:
                continue
            try:
                safe = _safe_join(root["path"], row["rel_path"])
            except HistoryDBError:
                continue
            if not os.path.isfile(safe):
                conn.execute("BEGIN IMMEDIATE")
                try:
                    conn.execute(
                        "UPDATE images SET status='missing' WHERE image_id=?", (row["image_id"],))
                    conn.commit()
                    result["missing"] += 1
                except Exception:
                    conn.rollback()
        # 只有在該 root 完整走過遍歷、檔案處理與 missing reconciliation 後才標記掃描時間。
        # 用 now_ms() 記錄完成當下；每個 root 各自獨立短交易，不把整個 rescan 包成一個長交易。
        # 遍歷失敗在上面的 continue 已跳過，因此失败 root 保留舊值，也不影響其他成功 root。
        try:
            conn.execute("BEGIN IMMEDIATE")
            conn.execute(
                "UPDATE history_roots SET last_scan_at=? WHERE root_id=?",
                (now_ms(), root["root_id"]))
            conn.commit()
        except Exception:
            conn.rollback()
    return result


# ── localStorage 舊資料遷移 ───────────────────────────────────────────────────

def legacy_fingerprint(item):
    parts = [
        str(item.get("filename") or ""),
        str(item.get("subfolder") or ""),
        str(item.get("type") or "output"),
        str(item.get("seed") if item.get("seed") is not None else ""),
        str(item.get("at") if item.get("at") is not None else ""),
    ]
    return hashlib.sha256("|".join(parts).encode("utf-8")).hexdigest()[:24]


def migrate_legacy(conn, items, root_id=None):
    """舊 ui.gallery 一次性遷移；可重複執行、失敗可重試、前端 marker 由呼叫端寫。

    缺欄位保留 *_present=0，绝不補空值冒充完整；不碰 user_meta。
    """
    if not isinstance(items, list):
        raise HistoryDBError("LEGACY_INVALID", "舊歷史格式不正確")
    roots = confirmed_roots(conn)
    if root_id:
        roots = [r for r in roots if r["root_id"] == root_id]
    out = {"migrated": 0, "pending": 0, "skipped": 0, "root_required": not bool(roots)}
    for item in items:
        if not isinstance(item, dict):
            out["skipped"] += 1
            continue
        fp = legacy_fingerprint(item)
        exists = conn.execute(
            "SELECT 1 FROM generation WHERE legacy_fingerprint=?", (fp,)).fetchone()
        if exists:
            out["skipped"] += 1
            continue
        sub = ""
        typ = "output"
        try:
            q = item.get("url") or ""
            if "?" in str(q):
                params = dict(x.split("=", 1) for x in str(q).split("?", 1)[1].split("&") if "=" in x)
                sub = params.get("subfolder", "")
                typ = params.get("type") or "output"
        except Exception:
            pass
        sub = str(item.get("subfolder") or sub)
        typ = str(item.get("type") or typ)
        hit, why = _candidate_location(conn, str(item.get("filename") or ""), sub, typ, roots)
        payload = {
            "generation_id": "legacy:" + fp,
            "images": [{"filename": item.get("filename"), "subfolder": sub, "type": typ}],
            "prompt": item.get("prompt"), "neg": item.get("neg"),
            "extra": item.get("extra"), "sel": item.get("sel"), "loras": item.get("loras"),
            "seed": item.get("seed"), "w": item.get("w"), "h": item.get("h"),
            "at": item.get("at") or now_ms(),
        }
        if hit is None:
            conn.execute("BEGIN IMMEDIATE")
            try:
                _upsert_pending(conn, "legacy:" + fp, payload, "root_unknown")
                conn.commit()
            except Exception:
                conn.rollback()
                raise
            out["pending"] += 1
            continue
        root, rel, full = hit
        key = location_key(root["root_id"], rel, typ)
        conn.execute("BEGIN IMMEDIATE")
        try:
            row = conn.execute("SELECT image_id FROM images WHERE location_key=?", (key,)).fetchone()
            if row:
                image_id = row["image_id"]
            else:
                image_id = hashlib.sha256((key + "|legacy|" + fp).encode()).hexdigest()[:24]
                stat = _stat_fields(full)
                conn.execute(
                    "INSERT INTO images(image_id,root_id,rel_path,location_key,filename,file_size,"
                    "mtime_ns,created_at,indexed_at,status,meta_level) "
                    "VALUES (?,?,?,?,?,?,?,?,?,'ok','partial')",
                    (image_id, root["root_id"], rel, key, str(item.get("filename") or ""),
                     stat["file_size"], stat["mtime_ns"], _created_at_ms(item.get("at")), now_ms()))
                conn.execute(
                    "INSERT INTO user_meta(image_id,favorite,hidden,tags_json,note,version,updated_at) "
                    "VALUES (?,0,0,'[]','',0,?)", (image_id, now_ms()))
            values = _payload_values(payload)
            values["generation_id"] = "legacy:" + fp
            _fill_generation(conn, image_id, values, "legacy_localstorage")
            conn.execute(
                "UPDATE generation SET legacy_fingerprint=? WHERE image_id=?", (fp, image_id))
            conn.commit()
            out["migrated"] += 1
        except Exception:
            conn.rollback()
            out["skipped"] += 1
    return out


__all__ = [
    "SCHEMA_VERSION", "SEP", "ALLOWED_EXT", "FRONT_PENDING_CAP", "MAX_RETRIES",
    "MS_MIN", "MS_MAX", "NS_PER_MS", "NS_MIN", "NS_MAX",
    "HistoryDBError", "now_ms", "open_db", "ensure_schema", "backup_db",
    "integrity_check", "get_app_state", "set_app_state", "normalize_rel_path",
    "location_key", "add_root", "confirm_root", "list_roots", "confirmed_roots",
    "resolve_image_path", "image_mime", "read_image_bytes", "parse_png_chunks",
    "parse_prompt_graph", "parse_png_metadata", "ingest", "pending_stats",
    "retry_pending", "list_images", "get_image_detail", "history_status",
    "get_user_meta", "set_user_meta", "reset_user_meta", "set_status",
    "remove_image", "mark_missing", "mark_deleted", "rescan",
    "legacy_fingerprint", "migrate_legacy",
]
