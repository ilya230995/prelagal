# Stage 1: build the static frontend
FROM node:24-slim AS frontend
WORKDIR /app
COPY frontend/package.json frontend/package-lock.json frontend/
RUN cd frontend && npm ci
COPY frontend frontend
COPY templates templates
COPY shared shared
RUN cd frontend && npm run build

# Stage 2: FastAPI backend serving the built frontend
FROM python:3.12-slim
COPY --from=ghcr.io/astral-sh/uv:0.13.8 /uv /usr/local/bin/uv
WORKDIR /app/backend
COPY backend/pyproject.toml backend/uv.lock ./
RUN uv sync --frozen --no-dev --no-install-project
COPY backend/app app
COPY shared /app/shared
RUN uv sync --frozen --no-dev
COPY --from=frontend /app/frontend/out /app/frontend/out
ENV STATIC_DIR=/app/frontend/out DATABASE_PATH=/tmp/prelegal.db SHARED_DIR=/app/shared
EXPOSE 8000
CMD ["uv", "run", "--no-sync", "uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000"]
