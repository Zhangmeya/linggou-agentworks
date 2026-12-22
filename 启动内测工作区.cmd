@echo off
setlocal
cd /d "%~dp0"
title AgentWorks - Trial
where.exe node.exe >nul 2>&1
if errorlevel 1 goto :neednode
node.exe -e "if(Number(process.versions.node.split('.')[0]) < 24) process.exit(1)"
if errorlevel 1 goto :neednode
if not exist "dist\index.html" goto :build
if not exist "runtime\trial.mjs" goto :build
if not exist "runtime\manage.mjs" goto :build
goto :setup

:build
if exist "node_modules\.bin\vite.cmd" goto :compile
call npm.cmd ci --no-fund --no-audit
if errorlevel 1 goto :failed
:compile
call npm.cmd run build
if errorlevel 1 goto :failed

:setup
set "AGENTWORKS_PORT=5190"
set "AGENTWORKS_ORIGIN="
set "AGENTWORKS_INIT_PASSWORD="
set "AGENTWORKS_DATA=%~dp0.trial"
if exist ".trial\workspace.sqlite" goto :verify
echo Set the first administrator password. Username: admin
node.exe "runtime\manage.mjs" init
if errorlevel 1 goto :failed

:verify
node.exe "runtime\manage.mjs" verify
if errorlevel 1 goto :failed
echo Open http://127.0.0.1:5190/ in your browser.
node.exe "runtime\trial.mjs"
if errorlevel 1 goto :failed
exit /b 0

:neednode
echo AgentWorks Trial requires Node.js 24 or newer.
:failed
echo Cannot start AgentWorks Trial. See README.md.
pause
exit /b 1
