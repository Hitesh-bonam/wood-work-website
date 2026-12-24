@echo off
title Publish website
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js is not installed. Download it from https://nodejs.org, install it, then double-click this file again.
  echo.
  pause
  exit /b 1
)
rem Saves images and site, brings down anything added from the phone, then sends it all to GitHub.
node src\sync.mjs publish
if errorlevel 1 (
  echo.
  pause
  exit /b 1
)
echo.
pause
