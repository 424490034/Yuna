@echo off
setlocal

if /i "%1"=="update" (
    echo openclaw is managed by YuanPlatform ^(bundled version^).
    echo.
    echo To update openclaw, update YuanPlatform:
    echo   Open YuanPlatform ^> Settings ^> Check for Updates
    exit /b 0
)

set OPENCLAW_EMBEDDED_IN=YunaPlatform
set OPENCLAW_NO_RESPAWN=1
set "NODE_EXE=%~dp0..\bin\node.exe"
set "OPENCLAW_ENTRY=%~dp0..\openclaw\openclaw.mjs"

set "_USE_BUNDLED_NODE=0"
if exist "%NODE_EXE%" (
    "%NODE_EXE%" -e "const [maj,min]=process.versions.node.split('.').map(Number);process.exit((maj>22||maj===22&&min>=16)?0:1)" >nul 2>&1
    if not errorlevel 1 set "_USE_BUNDLED_NODE=1"
)

if "%_USE_BUNDLED_NODE%"=="1" (
    "%NODE_EXE%" "%OPENCLAW_ENTRY%" %*
) else (
    set ELECTRON_RUN_AS_NODE=1
    "%~dp0..\..\yuna.exe" "%OPENCLAW_ENTRY%" %*
)
set _EXIT=%ERRORLEVEL%

endlocal & exit /b %_EXIT%
