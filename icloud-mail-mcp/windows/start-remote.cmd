@echo off
rem Starts the iCloud Mail connector for iPhone / claude.ai access.
rem Reads settings from ..\.env  (copy .env.example to .env first).
cd /d "%~dp0.."
if not exist ".env" (
  echo Missing .env - copy .env.example to .env and fill it in.
  pause
  exit /b 1
)
node --env-file=.env dist\http.js
