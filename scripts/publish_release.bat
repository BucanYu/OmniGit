@echo off
chcp 65001 >nul
title OmniGit - Publish Release to GitHub

echo =======================================================
echo        OmniGit - GitHub Release Publisher
echo =======================================================
echo.

set "REPO=BucanYu/OmniGit"
set "RELEASE_DIR=%~dp0..\app\release"
set "PRODUCT_VERSION="
for /f "tokens=*" %%a in ('powershell -NoProfile -Command "(Get-Content -Raw -Path '%~dp0..\app\package.json' | ConvertFrom-Json).version"') do set "PRODUCT_VERSION=%%a"
if "%PRODUCT_VERSION%"=="" set "PRODUCT_VERSION=0.7.0"

echo Current Version: v%PRODUCT_VERSION%
echo Target Repository: %REPO%
echo.

set "SETUP_EXE=%RELEASE_DIR%\OmniGit-Setup-%PRODUCT_VERSION%.exe"
set "WIN_ZIP=%RELEASE_DIR%\OmniGit-win32-x64.zip"
set "MAC_ARM_ZIP=%RELEASE_DIR%\OmniGit-v%PRODUCT_VERSION%-mac-arm64.zip"
set "MAC_X64_ZIP=%RELEASE_DIR%\OmniGit-v%PRODUCT_VERSION%-mac-x64.zip"

if not exist "%SETUP_EXE%" (
    echo [ERROR] Installer not found: %SETUP_EXE%
    echo Please run "scripts\build_desktop.bat" first to compile the release packages.
    pause
    exit /b 1
)

set "UPLOAD_ARGS="%SETUP_EXE%""
echo Found release artifacts:
echo   [OK] %SETUP_EXE%
if exist "%WIN_ZIP%" (
    echo   [OK] %WIN_ZIP%
    set "UPLOAD_ARGS=%UPLOAD_ARGS% "%WIN_ZIP%""
) else (
    echo   [MISS] %WIN_ZIP%
)
if exist "%MAC_ARM_ZIP%" (
    echo   [OK] %MAC_ARM_ZIP%
    set "UPLOAD_ARGS=%UPLOAD_ARGS% "%MAC_ARM_ZIP%""
) else (
    echo   [MISS] %MAC_ARM_ZIP%
)
if exist "%MAC_X64_ZIP%" (
    echo   [OK] %MAC_X64_ZIP%
    set "UPLOAD_ARGS=%UPLOAD_ARGS% "%MAC_X64_ZIP%""
) else (
    echo   [MISS] %MAC_X64_ZIP%
)
echo.

echo Checking GitHub CLI (gh)...
where gh >nul 2>nul
if errorlevel 1 (
    echo [NOTICE] GitHub CLI (gh) is not installed.
    echo.
    echo Manual publish checklist:
    echo 1. Open: https://github.com/%REPO%/releases/new
    echo 2. Select/Enter Tag: v%PRODUCT_VERSION%
    echo 3. Release Title: OmniGit v%PRODUCT_VERSION%
    echo 4. Upload all [OK] files listed above from: %RELEASE_DIR%
    echo 5. Copy v%PRODUCT_VERSION% section from CHANGELOG.md into release notes
    echo 6. Click "Publish release"
    echo.
    start https://github.com/%REPO%/releases/new
    pause
    exit /b 0
)

echo Creating GitHub Release v%PRODUCT_VERSION% and uploading all found artifacts...
gh release create "v%PRODUCT_VERSION%" %UPLOAD_ARGS% --repo "%REPO%" --title "OmniGit v%PRODUCT_VERSION%" --generate-notes
if errorlevel 1 (
    echo [ERROR] Failed to publish release via gh CLI. Please verify your login with "gh auth login".
) else (
    echo [SUCCESS] Release published successfully!
    echo View at: https://github.com/%REPO%/releases/tag/v%PRODUCT_VERSION%
)

pause
