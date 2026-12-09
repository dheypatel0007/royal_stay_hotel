@echo off
title ROYAL STAY HOTEL - Reception Management System
cd /d "%~dp0"
echo Starting ROYAL STAY HOTEL Server on http://localhost:5000 ...
start "" http://localhost:5000
npm start
pause
