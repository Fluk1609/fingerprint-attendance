@echo off
setlocal
cd /d "%~dp0"

set "PY_CMD=py -3.11"

echo =====================================
echo   Fingerprint Scanner Agent Builder
echo =====================================

echo.
echo [1/5] Checking Python 3.11...
%PY_CMD% --version
if errorlevel 1 goto error

if not exist "config\.env" (
    echo ERROR: config\.env not found.
    goto error
)

if not exist "agent.py" (
    echo ERROR: agent.py not found.
    goto error
)

if not exist "fingerprint.ico" (
    echo ERROR: fingerprint.ico not found.
    goto error
)

echo.
echo [2/5] Checking dependencies...
%PY_CMD% -c "from pyzkfp import ZKFP2; import clr, flask, flask_cors, requests; print('Dependencies OK')"
if errorlevel 1 (
    echo.
    echo Install missing dependencies with:
    echo py -3.11 -m pip install pyzkfp Flask Flask-Cors requests pythonnet clr_loader pyinstaller
    goto error
)

%PY_CMD% -m PyInstaller --version
if errorlevel 1 goto error

echo.
echo [3/5] Cleaning previous build...
if exist build rmdir /s /q build
if exist dist\ScannerAgent rmdir /s /q dist\ScannerAgent

if exist dist\ScannerAgent (
    echo ERROR: Cannot remove dist\ScannerAgent. Close ScannerAgent.exe and try again.
    goto error
)

echo.
echo [4/5] Building ScannerAgent.exe...
%PY_CMD% -m PyInstaller --clean --noconfirm ScannerAgent.spec
if errorlevel 1 goto error

if not exist "dist\ScannerAgent\ScannerAgent.exe" (
    echo ERROR: ScannerAgent.exe was not created.
    goto error
)

echo.
echo [5/5] Copying configuration...
if not exist "dist\ScannerAgent\config" mkdir "dist\ScannerAgent\config"
copy /Y "config\.env" "dist\ScannerAgent\config\.env"
if errorlevel 1 goto error

echo.
echo =====================================
echo   BUILD SUCCESSFUL
echo =====================================
echo Output: dist\ScannerAgent\ScannerAgent.exe
echo.
pause
exit /b 0

:error
echo.
echo =====================================
echo   BUILD FAILED
echo =====================================
pause
exit /b 1
