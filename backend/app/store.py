"""Small local history of generations submitted by this application."""

from contextlib import closing
import sqlite3
from datetime import datetime, timezone
from pathlib import Path

DB_PATH = Path(__file__).resolve().parents[2] / "data" / "jobs.sqlite3"


def _connect() -> sqlite3.Connection:
    DB_PATH.parent.mkdir(parents=True, exist_ok=True)
    connection = sqlite3.connect(DB_PATH)
    connection.row_factory = sqlite3.Row
    connection.execute("BEGIN IMMEDIATE")
    connection.execute("""
        CREATE TABLE IF NOT EXISTS jobs (
            id TEXT PRIMARY KEY,
            prompt TEXT NOT NULL,
            created_at TEXT NOT NULL
        )
    """)
    columns = {row[1] for row in connection.execute("PRAGMA table_info(jobs)")}
    if "video_format" not in columns:
        connection.execute("ALTER TABLE jobs ADD COLUMN video_format TEXT")
    if "duration_seconds" not in columns:
        connection.execute("ALTER TABLE jobs ADD COLUMN duration_seconds INTEGER")
    if "quality" not in columns:
        connection.execute("ALTER TABLE jobs ADD COLUMN quality TEXT")
    if "sampling_steps" not in columns:
        connection.execute("ALTER TABLE jobs ADD COLUMN sampling_steps INTEGER")
    if "provider" not in columns:
        connection.execute("ALTER TABLE jobs ADD COLUMN provider TEXT NOT NULL DEFAULT 'wan'")
    if "cancel_state" not in columns:
        connection.execute("ALTER TABLE jobs ADD COLUMN cancel_state TEXT")
    if "seed" not in columns:
        connection.execute("ALTER TABLE jobs ADD COLUMN seed INTEGER")
    connection.commit()
    return connection


def record_job(job_id: str, prompt: str, video_format: str | None, duration_seconds: int, quality: str | None, sampling_steps: int | None = None, *, provider: str = "wan", seed: int | None = None) -> None:
    with closing(_connect()) as connection, connection:
        connection.execute(
            "INSERT OR IGNORE INTO jobs (id, prompt, created_at, video_format, duration_seconds, quality, sampling_steps, provider, seed) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
            (job_id, prompt, datetime.now(timezone.utc).isoformat(), video_format, duration_seconds, quality, sampling_steps, provider, seed),
        )


def list_jobs(limit: int = 50) -> list[dict]:
    with closing(_connect()) as connection, connection:
        rows = connection.execute(
            "SELECT id, prompt, created_at, video_format, duration_seconds, quality, sampling_steps, provider, seed FROM jobs ORDER BY created_at DESC LIMIT ?",
            (limit,),
        ).fetchall()
    return [dict(row) for row in rows]


def job_provider(job_id: str) -> str | None:
    with closing(_connect()) as connection, connection:
        row = connection.execute("SELECT provider FROM jobs WHERE id=?", (job_id,)).fetchone()
    return row[0] if row else None

def job_cancel_state(job_id: str) -> str | None:
    with closing(_connect()) as connection:
        row = connection.execute("SELECT cancel_state FROM jobs WHERE id=?", (job_id,)).fetchone()
    return row[0] if row else None


def set_job_cancel_state(job_id: str, state: str) -> None:
    with closing(_connect()) as connection, connection:
        connection.execute(
            "UPDATE jobs SET cancel_state=? WHERE id=? AND (cancel_state IS NULL OR cancel_state='stopping')",
            (state, job_id),
        )
