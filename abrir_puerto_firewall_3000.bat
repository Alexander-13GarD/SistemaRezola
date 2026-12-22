@echo off
title Abrir Puertos 3000 y 5173 en Firewall de Windows (Rezola Red Local y APK)
net session >nul 2>&1
if %errorlevel% neq 0 (
    echo Solicitando permisos de Administrador para abrir los puertos 3000 y 5173 en el Firewall de Windows...
    powershell -NoProfile -Command "Start-Process '%~f0' -Verb RunAs"
    exit /b
)

echo Creando reglas de Firewall para permitir acceso por IP en red local (Backend 3000 y Web 5173)...
netsh advfirewall firewall delete rule name="Rezola Backend 3000" >nul 2>&1
netsh advfirewall firewall add rule name="Rezola Backend 3000" dir=in action=allow protocol=TCP localport=3000 profile=any enable=yes

netsh advfirewall firewall delete rule name="Rezola Frontend 5173" >nul 2>&1
netsh advfirewall firewall add rule name="Rezola Frontend 5173" dir=in action=allow protocol=TCP localport=5173 profile=any enable=yes
echo.
echo [OK] Puertos TCP 3000 (API/APK) y TCP 5173 (Web por IP) habilitados en el Firewall de Windows.
echo Ahora cualquier PC o celular en la misma red Wi-Fi/Ethernet podra conectarse usando tu IP actual.
echo.
pause
