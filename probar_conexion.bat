@echo off
chcp 65001 >nul
title Diagn?stico Sistema Rezola
cd /d "%~dp0"
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\probar_conexion.ps1"
pause
