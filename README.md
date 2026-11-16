# prelagal
## Running (V1 foundation)

Requires Docker and a `.env` with `OPENROUTER_API_KEY`.

```bash
scripts/start-mac.sh   # or start-linux.sh / start-windows.ps1
scripts/stop-mac.sh    # or stop-linux.sh / stop-windows.ps1
```

App and API are served at http://localhost:8000 (`/api/health`). The frontend is a static Next.js export served by FastAPI; the SQLite database is recreated on every start.
