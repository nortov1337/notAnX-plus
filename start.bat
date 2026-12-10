@echo off
setlocal
cd /d "%~dp0"

if not exist ".venv\Scripts\python.exe" (
  echo Missing .venv. Follow "Running on Windows" in README.md once, then come back.
  pause
  exit /b 1
)
if not exist "frontend\node_modules" (
  echo Missing frontend\node_modules. Run: npm.cmd --prefix frontend ci
  pause
  exit /b 1
)

:menu
echo.
echo   notAnX+
echo.
echo   1  Development - API with reload and Vite
echo   2  Build frontend and serve it from FastAPI
echo   0  Exit
echo.
set "choice="
set /p "choice=Choose: "
if "%choice%"=="1" goto dev
if "%choice%"=="2" goto build_serve
if "%choice%"=="0" exit /b 0
goto menu

:dev
echo Starting API on 127.0.0.1:8000 and Vite...
start "notAnX+ API" cmd /k ".venv\Scripts\python.exe -m uvicorn app.main:app --app-dir backend --reload --reload-dir backend"
start "notAnX+ web" cmd /k "npm.cmd --prefix frontend run dev"
timeout /t 4 >nul
start "" http://127.0.0.1:5173
exit /b 0

:build_serve
echo Building frontend...
call npm.cmd --prefix frontend run build
if errorlevel 1 (
  echo Build failed, nothing started.
  pause
  exit /b 1
)
echo Serving on http://127.0.0.1:8000
start "" http://127.0.0.1:8000
".venv\Scripts\python.exe" -m uvicorn app.main:app --app-dir backend
pause
exit /b 0
