@echo off
title DevEngine V8

cd /d "%~dp0"

echo ============================================
echo   DevEngine V8
echo   Frontend: http://localhost:5173
echo   Backend:  http://localhost:8000
echo   Press Ctrl+C to stop
echo ============================================
echo.

echo [INFO] Starting backend (log: devengine.log) ...
set PYTHONIOENCODING=utf-8
start /b python autogen_engine.py serve > devengine.log 2>&1

echo [INFO] Waiting 5s for backend ...
timeout /t 5 /nobreak >nul
echo [INFO] Done. Starting frontend ...
echo.
cd web
call npm run dev
