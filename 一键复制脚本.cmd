@echo off
chcp 65001 >nul
setlocal
title 复制 v3_optimized.js 到剪贴板
cd /d "%~dp0"

if not exist "v3_optimized.js" (
  echo 没找到 v3_optimized.js，请把本文件放在仓库根目录。
  pause
  exit /b 1
)

powershell -NoProfile -ExecutionPolicy Bypass -Command "Get-Content -LiteralPath '.\v3_optimized.js' -Raw -Encoding UTF8 | Set-Clipboard"

if errorlevel 1 (
  echo 复制失败。
  pause
  exit /b 1
)

echo.
echo 已把 v3_optimized.js 全文复制到剪贴板。
echo 现在去学习通播放页按 F12 - Console，Ctrl+V 粘贴，Enter 执行。
echo.
pause
