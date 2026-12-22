@echo off
chcp 65001 >nul
title Deteniendo Sistema Rezola...
cd /d "%~dp0"
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\detener_sistema.ps1"
pause
