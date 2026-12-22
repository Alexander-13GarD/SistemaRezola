@echo off
chcp 65001 >nul
title Iniciando Sistema Rezola...
cd /d "%~dp0"
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\iniciar_sistema.ps1"
pause
