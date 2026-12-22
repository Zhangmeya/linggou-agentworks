@echo off
setlocal
cd /d "%~dp0"
title AgentWorks
where.exe node.exe >nul 2>&1
if errorlevel 1 goto :neednode
node.exe -e "if(Number(process.versions.node.split('.')[0]) < 24) process.exit(1)"
if errorlevel 1 goto :neednode
if not exist "dist\index.html" goto :build
if not exist "runtime\start.mjs" goto :build
goto :start

:build
if exist "node_modules\.bin\vite.cmd" goto :compile
call npm.cmd ci --no-fund --no-audit
if errorlevel 1 goto :failed

:compile
call npm.cmd run build
if errorlevel 1 goto :failed

:start
if /i "%~1"=="--no-open" goto :quiet
node.exe "runtime\start.mjs" --open
if errorlevel 1 goto :failed
exit /b 0

:quiet
node.exe "runtime\start.mjs"
exit /b %errorlevel%

:neednode
echo AgentWorks requires Node.js 24 or newer.
:failed
echo Unable to start AgentWorks. See README.md.
if /i not "%~1"=="--no-open" pause
exit /b 1
