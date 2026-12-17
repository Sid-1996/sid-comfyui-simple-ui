"""history_created_at_migrate.py — images.created_at 單位修正工具（獨立、可驗證、可重複）。

只有這支工具負責把正式 DB 既有的奈秒 created_at 改成毫秒。設計限制：

  * 預設 dry-run／唯讀盤點；必須明確給 --db，不接受任何預設 DB 路徑。
  * 預設拒絕正式 DB（任何 SidSimpleUI 資料夾下的路徑）。
  * 正式 DB 必須同時明確給 --db（精確等於 EXPECTED_PRODUCTION_DB）、
    --allow-production 才准連線；正式寫入還要再加 --apply 與明確的 --backup-dir。
  * --allow-production 不能搭配任何其他 DB 路徑，不是通用繞過開關。
  * 寫入前用 SQLite Backup API 建立獨立備份，並重新開啟驗證 integrity／schema／
    完整資料快照與 migration 前一致；驗證失敗就不開始 migration。
  * migration 在單一 transaction 內只更新 images.created_at；失敗 rollback。
  * commit 後重新驗證；失敗時關閉連線並從已驗證備份還原，再次確認完整性與快照。
  * 不修改 schema version，不掛入正常啟動流程。
  * 重複執行安全：已是毫秒的資料不會二次轉換。

執行（本機隔離 DB）：
    python devtools/history_created_at_migrate.py --db <隔離DB絕對路徑>            # 唯讀盤點
    python devtools/history_created_at_migrate.py --db <隔離DB絕對路徑> --apply    # 實際寫入

正式 DB（只在完成獨立審查、專人明確授權、且服務已停止後由操作者執行）：
    python devtools/history_created_at_migrate.py --db "C:\\Users\\user\\AppData\\Local\\SidSimpleUI\\history.sqlite3" --allow-production
    python devtools/history_created_at_migrate.py --db "C:\\Users\\user\\AppData\\Local\\SidSimpleUI\\history.sqlite3" --allow-production --apply --backup-dir <正式DB目錄外的備份目錄>
"""

import argparse
import os
import sqlite3
import sys
import uuid
from pathlib import Path

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
if ROOT not in sys.path:
    sys.path.insert(0, ROOT)
import history_db as H


TABLES = ("schema_meta", "history_roots", "images", "generation", "user_meta",
          "pending_ingest", "app_state")
# 每張表用來逐列索引的欄位；完整快照存於 snapshot()["tables"]。
SNAPSHOT_KEYS = {
    "schema_meta": "version",
    "history_roots": "root_id",
    "images": "image_id",
    "generation": "image_id",
    "user_meta": "image_id",
    "pending_ingest": "generation_id",
    "app_state": "key",
}
IMG_FIELDS = (
    "image_id", "root_id", "rel_path", "location_key", "filename", "file_size",
    "mtime_ns", "width", "height", "format", "created_at", "indexed_at", "status",
    "content_sha256", "meta_level",
)


class MigrateError(Exception):
    """安全閘或前置條件失敗。"""


# 已由唯讀盤點報告確認的正式 DB 絕對路徑。測試可 patch 此常數指向隔離檔，
# 但工具的 --allow-production 只接受解析後與此值完全相同的路徑。
EXPECTED_PRODUCTION_DB = r"C:\Users\user\AppData\Local\SidSimpleUI\history.sqlite3"


def _norm(path):
    return os.path.normcase(os.path.realpath(path))


def expected_production_db():
    return _norm(EXPECTED_PRODUCTION_DB)


def is_production_db_path(db_path):
    return _norm(db_path) == expected_production_db()


def resolve_db_path(db_path, allow_production=False):
    """路徑安全閘。回傳 (real_path, is_production)；拒絕時擲 MigrateError。

    規則：
      - 必須明確給絕對路徑且檔案存在。
      - --allow-production 只能搭配「精確的正式 DB 路徑」，不是通用繞過。
      - 沒給 opt-in 時，正式 DB 與任何 SidSimpleUI 目錄下的 DB 都拒絕。
      - 其餘路徑一律視為隔離 DB，行為與原本完全相同。
    """
    if not isinstance(db_path, str) or not db_path.strip() or not os.path.isabs(db_path):
        raise MigrateError("必須明確指定 --db 絕對路徑；不接受預設值或相對路徑")
    real = _norm(db_path)
    if not os.path.isfile(real):
        raise MigrateError("DB 不存在：" + str(db_path))

    if allow_production:
        if real != expected_production_db():
            raise MigrateError(
                "--allow-production 只能搭配精確的正式 DB 路徑 %s；收到：%s" % (
                    expected_production_db(), real))
        return real, True

    if real == expected_production_db():
        raise MigrateError(
            "拒絕：這是正式 DB；須明確給 --allow-production（且 --db 必須是精確的正式路徑）")
    parts = [os.path.normcase(p) for p in os.path.normpath(real).split(os.sep)]
    if "sidsimpleui" in parts:
        raise MigrateError("拒絕：DB 位於正式使用者資料目錄 SidSimpleUI：" + real)
    return real, False


def assert_is_isolated_db(db_path):
    """向後相容的隔離 DB 安全閘（不含正式 DB opt-in）。"""
    real, _is_prod = resolve_db_path(db_path, allow_production=False)
    return real


def _open_ro(path):
    """唯讀連線；dry-run 與備份驗證都不會寫入。"""
    uri = Path(path).resolve().as_uri() + "?mode=ro"
    conn = sqlite3.connect(uri, uri=True, timeout=5.0)
    conn.row_factory = sqlite3.Row
    return conn


def classify(value):
    """保守分類：ms / ns / anomaly。邊界外的值一律 anomaly，不猜測。"""
    if isinstance(value, bool) or not isinstance(value, int):
        return "anomaly"
    if H.MS_MIN <= value <= H.MS_MAX:
        return "ms"
    if H.NS_MIN <= value <= H.NS_MAX:
        return "ns"
    return "anomaly"


def snapshot(conn):
    """讀取七張表的完整逐列快照（只讀）；缺表時給 0／空，不拋出例外。

    回傳結構：
      - data["tables"]：七張表各自 {主鍵值: 整列 dict}，是完整驗證的依據。
      - data["images"]／["generation"]／["user_meta"]：沿用既有呼叫的別名，
        與 data["tables"] 指向同一個 dict，不重複查詢、不改變舊呼叫端。
      - data["counts"]：沿用既有的表筆數。
    """
    data = {"counts": {}, "images": {}, "generation": {}, "user_meta": {}, "tables": {}}
    names = {r[0] for r in conn.execute(
        "SELECT name FROM sqlite_master WHERE type='table'")}
    for table in TABLES:
        rows = {}
        if table in names:
            key_col = SNAPSHOT_KEYS[table]
            for row in conn.execute("SELECT * FROM %s" % table):
                item = dict(row)
                key = item.get(key_col)
                if key is None:
                    key = "row-%d" % len(rows)
                rows[key] = item
        data["tables"][table] = rows
        data["counts"][table] = len(rows)
        if table in ("images", "generation", "user_meta"):
            data[table] = rows
    return data


def verify_schema(conn):
    """確認 schema 版本與主要資料表都存在；回傳錯誤清單。"""
    errors = []
    names = {r[0] for r in conn.execute(
        "SELECT name FROM sqlite_master WHERE type='table'")}
    missing = set(TABLES) - names
    if missing:
        errors.append("缺少必要資料表：%s" % ", ".join(sorted(missing)))
    if "schema_meta" not in names:
        return errors
    row = conn.execute("SELECT version FROM schema_meta LIMIT 1").fetchone()
    if not row:
        errors.append("schema_meta 沒有版本紀錄")
    elif int(row[0]) != H.SCHEMA_VERSION:
        errors.append("schema 版本 %s 與程式支援的 %d 不符" % (row[0], H.SCHEMA_VERSION))
    return errors


def inspect(db_path, allow_production=False):
    """唯讀盤點；回傳 DB 路徑、快照、分組、integrity、schema 錯誤與是否正式 DB。"""
    real, is_prod = resolve_db_path(db_path, allow_production=allow_production)
    conn = _open_ro(real)
    try:
        snap = snapshot(conn)
        groups = {"ms": [], "ns": [], "anomaly": []}
        for iid, row in snap["images"].items():
            groups[classify(row["created_at"])].append((iid, row["created_at"]))
        return {"db": real, "production": is_prod, "snapshot": snap, "groups": groups,
                "integrity": H.integrity_check(conn), "schema_errors": verify_schema(conn)}
    finally:
        conn.close()


def build_report(info):
    groups = info["groups"]
    ms = sorted(v for _, v in groups["ms"])
    ns = sorted(v for _, v in groups["ns"])
    converted = sorted(v // H.NS_PER_MS for v in ns)
    lines = [
        "DB: %s" % info["db"],
        "integrity_check: %s" % info["integrity"],
        "總筆數: %d" % len(info["snapshot"]["images"]),
        "毫秒量級: %d" % len(ms),
        "奈秒量級候選: %d" % len(ns),
        "無法判定/異常: %d" % len(groups["anomaly"]),
        "預計轉換: %d" % len(ns),
    ]
    if ms:
        lines.append("毫秒範圍(原值): %d ~ %d" % (ms[0], ms[-1]))
    if ns:
        lines.append("奈秒範圍(原值): %d ~ %d" % (ns[0], ns[-1]))
    if converted:
        lines.append("轉換後範圍(毫秒): %d ~ %d" % (converted[0], converted[-1]))
    if groups["anomaly"]:
        sample = ", ".join("%s=%r" % (i, v) for i, v in groups["anomaly"][:10])
        lines.append("異常值範例: %s" % sample)
    lines.append("可安全執行: %s" % (
        "否（異常值必須先人工確認）" if groups["anomaly"] else "是"))
    return "\n".join(lines)


def verify_backup(backup_path, before):
    """重新開啟備份，驗證 integrity、schema、主要表筆數與完整快照。"""
    errors = []
    snap = None
    conn = _open_ro(backup_path)
    try:
        errors.extend(["備份 " + e for e in verify_schema(conn)])
        if H.integrity_check(conn) != "ok":
            errors.append("備份 integrity_check 不是 ok")
        snap = snapshot(conn)
    finally:
        conn.close()
    if snap is not None:
        if snap["counts"] != before["counts"]:
            errors.append("備份表筆數與 migration 前不一致：%r != %r" % (
                snap["counts"], before["counts"]))
        if snap.get("tables", {}) != before.get("tables", {}):
            errors.append("備份七張表完整資料快照與 migration 前不一致")
        if snap != before:
            errors.append("備份資料快照與 migration 前不一致")
    return errors


def _production_backup_dir(backup_dir, db_real):
    """正式 DB 備份目錄必須明確指定，且位於正式 DB 目錄之外。"""
    if not backup_dir or not os.path.isabs(backup_dir):
        raise MigrateError("正式 DB 必須明確指定絕對路徑的 --backup-dir")
    norm = os.path.normcase(os.path.realpath(backup_dir))
    db_dir = os.path.normcase(os.path.dirname(db_real))
    if norm == db_dir or norm.startswith(db_dir + os.sep):
        raise MigrateError("備份目錄不可位於正式 DB 目錄或其子目錄：" + backup_dir)
    parts = [os.path.normcase(p) for p in os.path.normpath(norm).split(os.sep)]
    if "sidsimpleui" in parts:
        raise MigrateError("備份目錄不可位於 SidSimpleUI 正式資料目錄：" + backup_dir)
    return norm


def _assert_writable(db_real):
    """正式寫入前確認可取得安全寫入條件；被鎖定就直接拒絕，不強制繼續。"""
    conn = None
    try:
        conn = sqlite3.connect(db_real, timeout=1.0)
        conn.execute("PRAGMA busy_timeout = 1000")
        conn.execute("BEGIN IMMEDIATE")
        conn.rollback()
    except sqlite3.Error as exc:
        raise MigrateError("正式 DB 無法取得安全寫入條件（可能被其他程序鎖定）：%s" % exc)
    finally:
        if conn is not None:
            conn.close()


def verify_after(conn, before, ns_ids):
    """比對 migration 後：七張表逐列比對，只允許 images.created_at 的指定列改變。"""
    errors = []
    if H.integrity_check(conn) != "ok":
        errors.append("DB integrity_check 不是 ok")
    after = snapshot(conn)
    if after["counts"] != before["counts"]:
        errors.append("表筆數改變：%r -> %r" % (before["counts"], after["counts"]))

    # 非 images 的六張表：完整逐列資料必須完全相同。
    for table in TABLES:
        if table == "images":
            continue
        if after["tables"].get(table) != before["tables"].get(table):
            errors.append("%s 完整資料快照改變（不該有任何欄位變動）" % table)

    # images：image_id 集合不變；除 created_at 外所有欄位逐列相同；created_at 只做預期轉換。
    before_images = before["tables"].get("images", {})
    after_images = after["tables"].get("images", {})
    if set(after_images) != set(before_images):
        errors.append("image_id 集合改變")
    for iid, row in after_images.items():
        old = before_images.get(iid)
        if old is None:
            continue
        if row.get("mtime_ns") != old.get("mtime_ns"):
            errors.append("mtime_ns 改變：%s" % iid)
        for col in set(row) | set(old):
            if col == "created_at":
                continue
            if row.get(col) != old.get(col):
                errors.append("images.%s 改變：%s" % (col, iid))
        want = old["created_at"] // H.NS_PER_MS if iid in ns_ids else old["created_at"]
        if row["created_at"] != want:
            errors.append("created_at 不符合預期：%s (%r != %r)" % (
                iid, row["created_at"], want))
        if not (H.MS_MIN <= row["created_at"] <= H.MS_MAX):
            errors.append("created_at 不在毫秒量級：%s=%r" % (iid, row["created_at"]))
    return errors


def restore_from_backup(db_path, backup_path, before):
    """從已驗證備份還原，並重新檢查 integrity、重要表筆數與原始快照。

    呼叫前必須已關閉所有指向 db_path 的連線（Windows 檔案鎖定）。
    回傳錯誤清單；空清單代表還原成功且資料已回到 migration 前狀態。
    """
    errors = []
    try:
        if not H._restore_backup(db_path, backup_path):
            errors.append("從備份還原失敗：備份檔不可用或不存在")
            return errors
    except Exception as exc:
        errors.append("從備份還原失敗：%s" % exc)
        return errors

    conn = None
    snap = None
    try:
        conn = H.open_db(db_path)
        if H.integrity_check(conn) != "ok":
            errors.append("還原後 integrity_check 不是 ok")
        snap = snapshot(conn)
    except Exception as exc:
        errors.append("還原後重新檢查失敗：%s" % exc)
        return errors
    finally:
        if conn is not None:
            conn.close()

    if snap is not None:
        if snap["counts"] != before["counts"]:
            errors.append("還原後表筆數與原始快照不符：%r != %r" % (
                snap["counts"], before["counts"]))
        if snap.get("tables", {}) != before.get("tables", {}):
            errors.append("還原後七張表完整資料快照與原始快照不符")
        if snap != before:
            errors.append("還原後資料與 migration 前快照不符")
    return errors


def migrate(db_path, apply=False, backup_dir=None, allow_production=False):
    """執行盤點；apply=True 時才備份並寫入。回傳結構化結果（安全閘拒絕時擲例外）。"""
    info = inspect(db_path, allow_production=allow_production)
    result = {
        "db": info["db"],
        "production": info["production"],
        "total": len(info["snapshot"]["images"]),
        "ms": len(info["groups"]["ms"]),
        "ns": len(info["groups"]["ns"]),
        "anomaly": len(info["groups"]["anomaly"]),
        "integrity": info["integrity"],
        "applied": False,
        "converted": 0,
        "backup": None,
        "errors": [],
        "report": build_report(info),
    }
    if info["schema_errors"]:
        result["errors"].extend(["schema 檢查失敗：" + e for e in info["schema_errors"]])
        return result
    if info["integrity"] != "ok":
        result["errors"].append("DB integrity_check 不是 ok，拒絕執行")
        return result
    if info["groups"]["anomaly"]:
        result["errors"].append("存在無法判定/異常資料，已停止；請先人工確認")
        return result
    if not apply:
        return result
    if not info["groups"]["ns"]:
        # 已全部是毫秒：不建立備份、不寫入，安全重複執行。
        result["applied"] = True
        return result

    if info["production"]:
        backup_dir = _production_backup_dir(backup_dir, info["db"])
        _assert_writable(info["db"])
        backup_tag = "prod-%s" % uuid.uuid4().hex[:12]
    else:
        backup_dir = backup_dir or os.path.join(os.path.dirname(info["db"]), "history_backups")
        backup_tag = "created-at-ms"
    try:
        backup = H.backup_db(info["db"], backup_dir, backup_tag)
    except Exception as exc:
        result["errors"].append("建立備份失敗：%s" % exc)
        return result
    result["backup"] = backup
    berr = verify_backup(backup, info["snapshot"])
    if berr:
        result["errors"].extend(["備份驗證失敗：" + e for e in berr])
        return result

    ns_ids = {iid for iid, _ in info["groups"]["ns"]}
    conn = H.open_db(info["db"])
    need_restore = False
    try:
        conn.execute("BEGIN IMMEDIATE")
        for iid in sorted(ns_ids):
            conn.execute(
                "UPDATE images SET created_at = CAST(created_at / %d AS INTEGER) "
                "WHERE image_id=?" % H.NS_PER_MS, (iid,))
        errors = verify_after(conn, info["snapshot"], ns_ids)
        if errors:
            conn.rollback()
            result["errors"].extend(["驗證失敗，已 rollback：" + e for e in errors])
            # 額外保險：rollback 後若仍與備份不一致，关闭連線後從備份還原。
            need_restore = snapshot(conn) != info["snapshot"]
            return result
        conn.commit()
        result["converted"] = len(ns_ids)
        result["applied"] = True
    except Exception as exc:
        try:
            conn.rollback()
        except Exception:
            pass
        result["errors"].append("migration 失敗，已 rollback：%s" % exc)
        return result
    finally:
        conn.close()
        if need_restore:
            try:
                H._restore_backup(info["db"], backup)
                result["errors"].append("rollback 後與備份不一致，已從備份還原")
            except Exception as exc:
                result["errors"].append("還原備份失敗：%s" % exc)

    # commit 後用新連線再驗一次，並確認備份仍完好。
    post_errors = []
    try:
        check = H.open_db(info["db"])
        try:
            post_errors = verify_after(check, info["snapshot"], ns_ids)
        finally:
            check.close()
        berr = verify_backup(backup, info["snapshot"])
        if berr:
            post_errors.extend(["commit 後備份驗證失敗：" + e for e in berr])
    except Exception as exc:
        post_errors.append("commit 後驗證異常：%s" % exc)

    if post_errors:
        # 已 commit，交易 rollback 無效；必須關閉連線後從已驗證備份還原。
        result["errors"].extend(["commit 後驗證失敗：" + e for e in post_errors])
        result["applied"] = False
        result["converted"] = 0
        restore_errors = restore_from_backup(info["db"], backup, info["snapshot"])
        if restore_errors:
            result["errors"].extend(restore_errors)
            result["errors"].append(
                "資料狀態不確定，請勿使用此 DB；備份位置：%s" % backup)
        else:
            result["errors"].append(
                "已從備份還原至 migration 前狀態；備份位置：%s" % backup)
    return result


def main(argv=None):
    parser = argparse.ArgumentParser(
        description="images.created_at 單位修正工具（預設唯讀；正式 DB 預設拒絕）")
    parser.add_argument("--db", required=True, help="明確指定 DB 絕對路徑；不接受預設值")
    parser.add_argument("--apply", action="store_true", help="實際寫入；沒有此參數只做唯讀盤點")
    parser.add_argument("--backup-dir", default=None,
                        help="備份目錄；正式 DB 必須明確指定位於其目錄之外的絕對路徑")
    parser.add_argument("--allow-production", action="store_true",
                        help="正式 DB opt-in：只接受精確的正式 DB 路徑；單獨使用仍只做 dry-run")
    args = parser.parse_args(argv)
    try:
        result = migrate(args.db, apply=args.apply, backup_dir=args.backup_dir,
                         allow_production=args.allow_production)
    except MigrateError as exc:
        print("拒絕執行：" + str(exc), file=sys.stderr)
        return 2
    print(result["report"])
    if result["backup"]:
        print("備份位置：" + result["backup"])
    print("已寫入：%s；轉換筆數：%d" % (
        "是" if result["applied"] else "否", result["converted"]))
    for err in result["errors"]:
        print("錯誤：" + err, file=sys.stderr)
    return 1 if result["errors"] else 0


if __name__ == "__main__":
    sys.exit(main())
