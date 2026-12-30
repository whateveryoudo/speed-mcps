from contextlib import closing
import json
import sqlite3
import re
from pathlib import Path
from re import fullmatch

from mcp.server import MCPServer

mcp = MCPServer("sqlite-readonly-mcp")
DB_PATH = Path(__file__).resolve().parent.parent / "shared-db/demo.db"
MAX_ROWS = 50


def _connect_ro() -> sqlite3.Connection:
    if not DB_PATH.exists():
        raise FileNotFoundError(f"Database not found:{DB_PATH}")
    conn = sqlite3.connect(f"file:{DB_PATH.as_posix()}?mode=ro", uri=True)
    conn.row_factory = sqlite3.Row
    return conn


@mcp.tool()
def list_tables() -> str:
    """list all user tables in the SQLite databases"""
    with closing(_connect_ro()) as conn:
        c = conn.execute(
            "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name"
        )
        rows = c.fetchall()
        return json.dumps([r["name"] for r in rows], ensure_ascii=False)


@mcp.tool()
def describe_table(table_name: str) -> str:
    """Return column definitions (name, type , notnull pk) for a given table."""
    if not fullmatch(r"[A-Za-z_][A-Za-z0-9_]*", table_name):
        return "Error: invalid table name"
    with closing(_connect_ro()) as conn:
        rows = conn.execute(f"PRAGMA table_info({table_name})").fetchall()
        if not rows:
            return f"table '{table_name}' not found."
        cols = [dict(r) for r in rows]
        return json.dumps(cols, ensure_ascii=False, indent=2)


@mcp.tool()
def query_readonly(sql: str) -> str:
    """Execute a read-only SELECT/WITH SQL query against the SQLite database(max 50 rows)"""
    cleaned = sql.strip().rstrip(";").strip()
    if not cleaned:
        return "Error: SQL query is Empty"
    if ";" in cleaned:
        return "Error: multiple SQL statements are not allowed."
    if not re.match(r"^(SELECT|WITH)\b",cleaned, flags=re.IGNORECASE):
        return "ERROR: only SELECT or WITH queries are allowed"
    with closing(_connect_ro()) as conn:
        rows = conn.execute(cleaned).fetchmany(MAX_ROWS + 1)
        truncated = len(rows) > MAX_ROWS
        result = [dict(r) for r in rows[:MAX_ROWS]]
        payload = {"rows": result, "count": len(result), "truncated": truncated}
        return json.dumps(payload, ensure_ascii=False, indent=2)


if __name__ == "__main__":
    mcp.run(transport="streamable-http", host="127.0.0.1",port=8001)
