from __future__ import annotations

import os
import pathlib
import re
import shutil
import sqlite3
import sys

SRC_ROOT = pathlib.Path(__file__).resolve().parent.parent
DST_ROOT = SRC_ROOT.parent / "star-moon-wheel-github"

ALLOWED_DIRS = {"server", "shared", "web", "scripts", "docs", "content"}
ALLOWED_ROOT_FILES = {
    "package.json",
    "pnpm-lock.yaml",
    "pnpm-workspace.yaml",
    "tsconfig.json",
    "vite.config.ts",
    "index.html",
    ".gitignore",
    ".env.example",
    "README.md",
    "DESIGN.md",
    "LICENSE",
    "启动星月转盘.bat",
}

EXCLUDED_REL_PREFIXES = (
    "data",
    "content/custom",
    "node_modules",
    "dist",
    ".git",
)
EXCLUDED_DIR_NAMES = {"__pycache__", "node_modules", "dist", ".git"}
FORBIDDEN_SUFFIXES = {".db", ".db-wal", ".db-shm", ".sqlite", ".sqlite3", ".lnk", ".log", ".key", ".pem"}

SECRET_REGEXES = [
    ("OPENAI_SK", re.compile(r"sk-[A-Za-z0-9_-]{8,}")),
    ("GEMINI_AIZA", re.compile(r"AIza[0-9A-Za-z_-]{16,}")),
    ("GITHUB_PAT", re.compile(r"(?:ghp_|gho_|github_pat_)[A-Za-z0-9_]{12,}")),
    ("XAI_KEY", re.compile(r"xai-[A-Za-z0-9_-]{12,}")),
    ("GROQ_KEY", re.compile(r"gsk_[A-Za-z0-9]{16,}")),
    ("BEARER_LITERAL", re.compile(r"Bearer\s+[A-Za-z0-9._-]{12,}")),
]

LOCAL_PII_REGEXES = [
    ("LOCAL_USER_OR_PATH", re.compile(r"(?:C:[/\\]Users[/\\]|Y:[/\\]souluna)", re.I)),
]
_home_user = pathlib.Path.home().name
if _home_user and len(_home_user) >= 3:
    LOCAL_PII_REGEXES.append(("OS_USERNAME", re.compile(r"\b" + re.escape(_home_user) + r"\b", re.I)))


def load_live_secrets_from_db(db_path: pathlib.Path) -> list[str]:
    if not db_path.exists():
        return []
    secrets: list[str] = []
    con = sqlite3.connect(str(db_path))
    try:
        cur = con.cursor()
        tables = {r[0] for r in cur.execute("SELECT name FROM sqlite_master WHERE type='table'").fetchall()}
        if "providers" in tables:
            for (api_key,) in cur.execute("SELECT api_key FROM providers WHERE api_key IS NOT NULL"):
                val = str(api_key).strip()
                if len(val) >= 6:
                    secrets.append(val)
    finally:
        con.close()
    return secrets


def should_exclude(rel: pathlib.Path) -> bool:
    posix = rel.as_posix()
    if any(part in EXCLUDED_DIR_NAMES for part in rel.parts):
        return True
    for pref in EXCLUDED_REL_PREFIXES:
        if posix == pref or posix.startswith(pref + "/"):
            return True
    name = rel.name
    if name == ".env" or (name.startswith(".env.") and name != ".env.example"):
        return True
    for suf in FORBIDDEN_SUFFIXES:
        if name.lower().endswith(suf):
            return True
    return False


def export_clean_copy() -> tuple[int, int]:
    if DST_ROOT.exists():
        for child in DST_ROOT.iterdir():
            if child.name == ".git":
                continue
            if child.is_dir():
                shutil.rmtree(child)
            else:
                child.unlink()
    else:
        DST_ROOT.mkdir(parents=True, exist_ok=True)

    copied = 0
    excluded = 0

    for item in SRC_ROOT.iterdir():
        rel = item.relative_to(SRC_ROOT)
        if item.is_file():
            if item.name in ALLOWED_ROOT_FILES and not should_exclude(rel):
                shutil.copy2(item, DST_ROOT / item.name)
                copied += 1
            else:
                excluded += 1
            continue

        if item.is_dir():
            if item.name not in ALLOWED_DIRS:
                excluded += 1
                continue
            for dirpath, dirnames, filenames in os.walk(item):
                cur_dir = pathlib.Path(dirpath)
                rel_dir = cur_dir.relative_to(SRC_ROOT)
                # Prune excluded subdirectories early
                kept_dirs: list[str] = []
                for d in dirnames:
                    if should_exclude(rel_dir / d):
                        excluded += 1
                    else:
                        kept_dirs.append(d)
                dirnames[:] = kept_dirs

                if should_exclude(rel_dir):
                    continue

                dst_dir = DST_ROOT / rel_dir
                dst_dir.mkdir(parents=True, exist_ok=True)
                for fn in filenames:
                    src_file = cur_dir / fn
                    rel_file = src_file.relative_to(SRC_ROOT)
                    if should_exclude(rel_file):
                        excluded += 1
                        continue
                    shutil.copy2(src_file, dst_dir / fn)
                    copied += 1

    return copied, excluded


def audit_clean_copy() -> None:
    live_secrets = load_live_secrets_from_db(SRC_ROOT / "data" / "star-moon-wheel.db")
    violations: list[str] = []
    total_files = 0
    total_bytes = 0
    webp_count = 0

    for dirpath, dirnames, filenames in os.walk(DST_ROOT):
        cur_dir = pathlib.Path(dirpath)
        rel_dir = cur_dir.relative_to(DST_ROOT)
        if rel_dir == pathlib.Path(".") and ".git" in dirnames:
            dirnames.remove(".git")
        for d in dirnames:
            rel_sub = (rel_dir / d).as_posix()
            if d in EXCLUDED_DIR_NAMES or rel_sub in EXCLUDED_REL_PREFIXES:
                violations.append(f"Forbidden directory exported: {rel_sub}")

        for fn in filenames:
            p = cur_dir / fn
            rel = p.relative_to(DST_ROOT)
            posix = rel.as_posix()
            total_files += 1
            size = p.stat().st_size
            total_bytes += size
            if p.suffix.lower() == ".webp":
                webp_count += 1

            if should_exclude(rel):
                violations.append(f"Forbidden path exported: {posix}")
            if size > 5 * 1024 * 1024:
                violations.append(f"File exceeds 5MB ({size / 1024 / 1024:.2f}MB): {posix}")

            # Skip binary image payload scan for regexes
            if p.suffix.lower() in {".webp", ".png", ".jpg", ".jpeg", ".gif", ".ico"}:
                continue

            txt = p.read_text(encoding="utf-8", errors="ignore")
            for label, rx in SECRET_REGEXES + LOCAL_PII_REGEXES:
                for m in rx.finditer(txt):
                    line_no = txt.count("\n", 0, m.start()) + 1
                    violations.append(f"[{label}] {posix}:{line_no}")

            for idx, secret in enumerate(live_secrets):
                if secret in txt:
                    violations.append(f"[LIVE_DB_KEY_{idx}] matched inside {posix}")

    if violations:
        print("AUDIT FAILED:")
        for v in violations:
            print("  -", v)
        sys.exit(1)

    total_mb = total_bytes / (1024 * 1024)
    print(f"Export directory: {DST_ROOT}")
    print(f"Total files: {total_files} ({total_mb:.2f} MB), companion/artwork WebP files: {webp_count}")
    print("AUDIT PASSED: 0 secrets, 0 DBs, 0 personal memories, 0 local paths")


if __name__ == "__main__":
    copied, excluded = export_clean_copy()
    print(f"Copied {copied} clean files (pruned/excluded {excluded} entries).")
    audit_clean_copy()
