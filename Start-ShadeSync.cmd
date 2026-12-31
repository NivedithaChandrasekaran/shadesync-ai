@echo off
cd /d "%~dp0"
docker info >nul 2>&1
if errorlevel 1 (
  echo Open Docker Desktop with Linux containers and wait for the engine to start.
  pause
  exit /b 1
)
echo Preparing ShadeSync. The first run downloads the database and AI models.
docker compose up --build --wait
if errorlevel 1 (
  docker compose logs --tail 25
  echo Check Docker Desktop and close any Vite server using port 5173.
  pause
  exit /b 1
)
start "" "http://127.0.0.1:5173/register"
