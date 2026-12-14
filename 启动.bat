@echo off
chcp 936 >nul
title Kbitai Studio 启动器
setlocal EnableExtensions

set "ROOT=%~dp0"
set "NODE=%USERPROFILE%\.dsh\dsh-runtimes\dsh-primary-runtime\dependencies\node\bin\node.exe"
if not exist "%NODE%" set "NODE=node"

echo ============================================
echo   Kbitai Studio 本地启动
echo   后端 3001 / 前端 3000
echo ============================================
echo.

echo [0/3] 清理旧进程 ...
for /f "tokens=5" %%p in ('netstat -ano ^| findstr ":3000" ^| findstr "LISTENING"') do taskkill /f /pid %%p >nul 2>&1
for /f "tokens=5" %%p in ('netstat -ano ^| findstr ":3001" ^| findstr "LISTENING"') do taskkill /f /pid %%p >nul 2>&1
ping -n 2 127.0.0.1 >nul

echo [0/4] 启动数据库（WSL MySQL）...
start "WSL DB" /min wsl.exe -d Ubuntu-22.04 -u root -e sleep infinity
wsl.exe -d Ubuntu-22.04 -u root -e /usr/sbin/service mysql start >nul 2>&1
ping -n 3 127.0.0.1 >nul

echo [1/3] 启动后端 ...
start "Kbitai Backend" /D "%ROOT%backend" cmd /k ""%NODE%" server.js"

ping -n 3 127.0.0.1 >nul

echo [2/3] 启动前端（Vite 3000）...
start "Kbitai Web" /D "%ROOT%" cmd /k ""%NODE%" node_modules\vite\bin\vite.js --host 127.0.0.1 --port 3000 --strictPort"

ping -n 4 127.0.0.1 >nul

echo [3/3] 打开浏览器 ...
start "" "http://localhost:3000/aitools/architect/"

echo.
echo 已启动。两个黑窗口不要关；关闭即停止服务。
echo 停止可用「停止.bat」。
pause
