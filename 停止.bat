@echo off
chcp 936 >nul
title Kbitai Studio 停止
setlocal EnableExtensions

echo 正在停止 3000 / 3001 端口上的进程 ...

for /f "tokens=5" %%p in ('netstat -ano ^| findstr ":3000" ^| findstr "LISTENING"') do (
  taskkill /f /pid %%p >nul 2>&1
)
for /f "tokens=5" %%p in ('netstat -ano ^| findstr ":3001" ^| findstr "LISTENING"') do (
  taskkill /f /pid %%p >nul 2>&1
)

echo 完成。
ping -n 2 127.0.0.1 >nul