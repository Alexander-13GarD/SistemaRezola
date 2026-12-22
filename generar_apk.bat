@echo off
chcp 65001 >nul
title Generando APK Android Rezola...
cd /d "%~dp0"
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\generar_apk.ps1"
pause
