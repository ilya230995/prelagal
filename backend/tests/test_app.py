import sqlite3

from fastapi.testclient import TestClient

from app import db, main


def test_health_and_fresh_db(tmp_path, monkeypatch):
    path = tmp_path / "t.db"
    monkeypatch.setattr(db, "DB_PATH", path)
    path.write_text("stale")  # leftover from a previous run must be wiped
    with TestClient(main.app) as client:
        assert client.get("/api/health").json() == {"status": "ok"}
    with sqlite3.connect(path) as conn:
        cols = [r[1] for r in conn.execute("PRAGMA table_info(users)")]
    assert cols == ["id", "email", "password_hash", "created_at"]


def test_init_db_resets_data(tmp_path):
    path = tmp_path / "t.db"
    db.init_db(path)
    with sqlite3.connect(path) as conn:
        conn.execute("INSERT INTO users (email, password_hash) VALUES ('a@b.c', 'x')")
    db.init_db(path)
    with sqlite3.connect(path) as conn:
        assert conn.execute("SELECT COUNT(*) FROM users").fetchone()[0] == 0


def test_serves_frontend(tmp_path, monkeypatch):
    import importlib

    (tmp_path / "index.html").write_text("<h1>hi</h1>")
    monkeypatch.setenv("STATIC_DIR", str(tmp_path))
    monkeypatch.setenv("DATABASE_PATH", str(tmp_path / "t.db"))
    reloaded = importlib.reload(main)
    try:
        with TestClient(reloaded.app) as client:
            assert "hi" in client.get("/").text
            assert client.get("/api/health").status_code == 200
    finally:
        monkeypatch.undo()
        importlib.reload(main)
