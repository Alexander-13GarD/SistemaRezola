# ==============================================================================
# Script de Inicio Automatico - Sistema de Control de Accesos Rezola
# Incluye:
#   1. PC Local: http://localhost:5173 (Sin aviso "No seguro" + Camara activa)
#   2. Red Local / IP Automatica: http://<TU_IP>:5173 y http://<TU_IP>:3000
#      (Identifica automaticamente tu red Wi-Fi / Ethernet y se actualiza sola)
#   3. Celulares: Tunel HTTPS Oficial Cloudflare (Candado seguro + Camara activa)
# ==============================================================================

$ErrorActionPreference = "Continue"

$root = Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path)
$backendDir = Join-Path $root "backend"
$frontendDir = Join-Path $root "frontend"
$toolsDir = Join-Path $root ".tools"
$cfExe = Join-Path $toolsDir "cloudflared.exe"
$cfLog = Join-Path $toolsDir "tunel.log"
$detectorRedScript = Join-Path $root "scripts\detectar_red.js"

Clear-Host
Write-Host "====================================================================" -ForegroundColor Cyan
Write-Host "    [REZOLA] INICIANDO SISTEMA DE CONTROL DE ACCESOS HOSPITALARIO   " -ForegroundColor Yellow -BackgroundColor DarkBlue
Write-Host "    LOCALHOST + IP DE RED AUTOMATICA + TUNEL HTTPS PARA CELULARES   " -ForegroundColor White -BackgroundColor DarkBlue
Write-Host "====================================================================" -ForegroundColor Cyan
Write-Host ""

# 1. Comprobar Node.js
try {
    $null = node -v
} catch {
    Write-Host " [ERROR FATAL] Node.js no está instalado." -ForegroundColor Red
    Write-Host " Por favor instala Node.js desde https://nodejs.org/ antes de continuar." -ForegroundColor Yellow
    pause
    exit 1
}

# 2. Funcion para liberar puertos y procesos previos
function Liberar-Puerto([int]$puerto, [string]$nombreServicio) {
    $conns = Get-NetTCPConnection -LocalPort $puerto -ErrorAction SilentlyContinue
    if ($conns) {
        Write-Host " [!] El puerto $puerto ($nombreServicio) ya estaba ocupado. Liberandolo..." -ForegroundColor DarkYellow
        $pids = $conns | Select-Object -ExpandProperty OwningProcess -Unique
        foreach ($pidProc in $pids) {
            if ($pidProc -and $pidProc -ne 0) {
                Stop-Process -Id $pidProc -Force -ErrorAction SilentlyContinue
            }
        }
        Start-Sleep -Seconds 1
    }
}

Liberar-Puerto 3000 "Backend"
Liberar-Puerto 5173 "Frontend HTTP"
Liberar-Puerto 443 "Frontend HTTPS Anterior"
Liberar-Puerto 8443 "Frontend Anterior"
Stop-Process -Name "cloudflared" -Force -ErrorAction SilentlyContinue

# 3. Asegurar archivos .env (backend y frontend)
$backendEnv = Join-Path $backendDir ".env"
$backendEnvEx = Join-Path $backendDir ".env.example"
if (-not (Test-Path $backendEnv) -and (Test-Path $backendEnvEx)) {
    Write-Host " [*] Creando archivo backend/.env desde plantilla de ejemplo..." -ForegroundColor Gray
    Copy-Item $backendEnvEx $backendEnv
}

$frontendEnv = Join-Path $frontendDir ".env"
$frontendEnvEx = Join-Path $frontendDir ".env.example"
if (-not (Test-Path $frontendEnv) -and (Test-Path $frontendEnvEx)) {
    Write-Host " [*] Creando archivo frontend/.env desde plantilla de ejemplo..." -ForegroundColor Gray
    Copy-Item $frontendEnvEx $frontendEnv
}

# Verificar si backend/.env aun conserva el placeholder de contraseña SQL
if (Test-Path $backendEnv) {
    $envRaw = Get-Content $backendEnv -Raw -ErrorAction SilentlyContinue
    if ($envRaw -match 'DB_PASSWORD\s*=\s*CAMBIA_ESTA_CONTRASENA') {
        Write-Host ""
        Write-Host " [!] ATENCION: 'backend/.env' aún tiene la contraseña de ejemplo (CAMBIA_ESTA_CONTRASENA)." -ForegroundColor Yellow
        Write-Host "     Edita 'backend/.env' con tu usuario/contraseña de SQL Server" -ForegroundColor White
        Write-Host "     (si ejecutaste database/02_catalogos.sql sin cambios, usuario_app usa '12345')." -ForegroundColor Gray
        Write-Host ""
    }
}

# 3.5 Detectar red activa (Wi-Fi / Ethernet) y actualizar backend/.env automaticamente
$redInfo = $null
if (Test-Path $detectorRedScript) {
    try {
        $redJson = node "`"$detectorRedScript`"" --sync 2>$null
        if ($redJson) {
            $redInfo = $redJson | ConvertFrom-Json
        }
    } catch {
        $redInfo = $null
    }
}

if ($redInfo -and $redInfo.ip) {
    Write-Host " [RED] Red identificada : $($redInfo.red)" -ForegroundColor Green
    Write-Host " [RED] IP local activa  : $($redInfo.ip) (configuración actualizada automáticamente)" -ForegroundColor Green
} else {
    Write-Host " [RED] Sin adaptador LAN/Wi-Fi activo. Iniciando en modo localhost." -ForegroundColor Yellow
}
Write-Host ""

# 4. Asegurar dependencias de Node.js si se clono de GitHub por primera vez (npm ci reproducible)
$backendModules = Join-Path $backendDir "node_modules"
if (-not (Test-Path $backendModules)) {
    $cmdInstallBackend = if (Test-Path (Join-Path $backendDir "package-lock.json")) { "npm ci" } else { "npm install" }
    Write-Host " [*] Instalando librerías de Backend por primera vez ($cmdInstallBackend)..." -ForegroundColor Yellow
    Start-Process -FilePath "cmd.exe" -ArgumentList "/c $cmdInstallBackend" -WorkingDirectory $backendDir -Wait
}

$frontendModules = Join-Path $frontendDir "node_modules"
if (-not (Test-Path $frontendModules)) {
    $cmdInstallFrontend = if (Test-Path (Join-Path $frontendDir "package-lock.json")) { "npm ci" } else { "npm install" }
    Write-Host " [*] Instalando librerías de Frontend por primera vez ($cmdInstallFrontend)..." -ForegroundColor Yellow
    Start-Process -FilePath "cmd.exe" -ArgumentList "/c $cmdInstallFrontend" -WorkingDirectory $frontendDir -Wait
}

# 5. Compilar Backend si no existe dist/index.js o si el codigo TypeScript fue actualizado
$backendDist = Join-Path $backendDir "dist\index.js"
$requiereCompilar = -not (Test-Path $backendDist)
if (-not $requiereCompilar) {
    $fechaDist = (Get-Item $backendDist).LastWriteTimeUtc
    $ultimoSrc = Get-ChildItem -Path (Join-Path $backendDir "src") -Recurse -Filter "*.ts" -ErrorAction SilentlyContinue |
        Sort-Object LastWriteTimeUtc -Descending |
        Select-Object -First 1
    if ($ultimoSrc -and $ultimoSrc.LastWriteTimeUtc -gt $fechaDist) {
        $requiereCompilar = $true
    }
}
if ($requiereCompilar) {
    Write-Host " [*] Compilando Backend TypeScript (npm run build)..." -ForegroundColor Yellow
    Start-Process -FilePath "cmd.exe" -ArgumentList "/c npm run build" -WorkingDirectory $backendDir -Wait
}

# 6. Iniciar Backend en una ventana separada
Write-Host " [1/4] Iniciando Backend en puerto 3000 (localhost + IP de red)..." -ForegroundColor Cyan
Start-Process -FilePath "cmd.exe" -ArgumentList "/k title [Rezola Backend - Puerto 3000] & npm start" -WorkingDirectory $backendDir

# 7. Esperar a que el backend responda con salud y conexion a BD
Write-Host " [*] Conectando con Base de Datos SQL Server..." -NoNewline -ForegroundColor Gray
$backendListo = $false
for ($i = 1; $i -le 15; $i++) {
    Start-Sleep -Seconds 1
    try {
        $resp = Invoke-RestMethod -Uri "http://127.0.0.1:3000/health" -TimeoutSec 2 -ErrorAction Stop
        if ($resp.status -eq "ok" -and $resp.database -eq "connected") {
            $backendListo = $true
            if ($resp.network) {
                $redInfo = $resp.network
            }
            break
        }
    } catch {
        Write-Host "." -NoNewline -ForegroundColor Gray
    }
}
Write-Host ""

if ($backendListo) {
    Write-Host " [OK] Backend y SQL Server conectados exitosamente." -ForegroundColor Green
    $seedScript = Join-Path $backendDir "dist\scripts\seed.js"
    if (Test-Path $seedScript) {
        Write-Host " [*] Verificando usuarios iniciales, turnos y pacientes (seed)..." -ForegroundColor Gray
        Start-Process -FilePath "node" -ArgumentList "`"$seedScript`"" -WorkingDirectory $backendDir -WindowStyle Hidden -Wait
    }
} else {
    Write-Host " [!] ADVERTENCIA: La base de datos SQL Server aún no responde." -ForegroundColor Yellow
    Write-Host "     Revisa 'backend/.env' o ejecuta 'probar_conexion.bat'." -ForegroundColor Gray
}

# 8. Iniciar Frontend Vite en puerto 5173 (0.0.0.0: localhost + IP de red)
Write-Host " [2/4] Iniciando Frontend Vite en puerto 5173 (localhost + IP de red)..." -ForegroundColor Cyan
Start-Process -FilePath "cmd.exe" -ArgumentList "/k title [Rezola Frontend - Puerto 5173] & npm run dev" -WorkingDirectory $frontendDir

# Esperar a que Vite este escuchando
for ($w = 1; $w -le 10; $w++) {
    Start-Sleep -Seconds 1
    try {
        $null = Invoke-WebRequest -Uri "http://127.0.0.1:5173" -UseBasicParsing -TimeoutSec 2 -ErrorAction Stop
        break
    } catch {
        # Esperando a que Vite termine de arrancar
    }
}

# 9. Iniciar Tunel HTTPS Oficial de Cloudflare para Celulares
Write-Host " [3/4] Generando enlace HTTPS seguro oficial para Celulares..." -ForegroundColor Cyan
$urlCelularSegura = $null

$cfCmd = Get-Command cloudflared -ErrorAction SilentlyContinue
if ($cfCmd) {
    $cfExe = $cfCmd.Source
} elseif (-not (Test-Path $cfExe)) {
    Write-Host " [*] Descargando herramienta de certificado Cloudflare (solo la 1ra vez)..." -ForegroundColor Yellow
    if (-not (Test-Path $toolsDir)) {
        New-Item -ItemType Directory -Path $toolsDir -Force | Out-Null
    }
    try {
        [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
        Invoke-WebRequest -Uri "https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-windows-amd64.exe" -OutFile $cfExe -UseBasicParsing
    } catch {
        Write-Host " [!] No se pudo descargar cloudflared (verifica conexión a Internet)." -ForegroundColor DarkYellow
    }
}

if (Test-Path $cfExe) {
    if (-not (Test-Path $toolsDir)) {
        New-Item -ItemType Directory -Path $toolsDir -Force | Out-Null
    }
    if (Test-Path $cfLog) {
        Remove-Item $cfLog -Force -ErrorAction SilentlyContinue
    }
    Start-Process -FilePath $cfExe -ArgumentList "tunnel --url http://localhost:5173 --logfile `"$cfLog`"" -WindowStyle Minimized
    Write-Host " [*] Esperando certificado SSL oficial de Cloudflare" -NoNewline -ForegroundColor Gray
    for ($j = 1; $j -le 15; $j++) {
        Start-Sleep -Seconds 1
        Write-Host "." -NoNewline -ForegroundColor Gray
        if (Test-Path $cfLog) {
            $logContent = Get-Content $cfLog -Raw -ErrorAction SilentlyContinue
            if ($logContent -match "https://[a-zA-Z0-9-]+\.trycloudflare\.com") {
                $urlCelularSegura = $Matches[0]
                break
            }
        }
    }
    Write-Host ""
}

# 10. Abrir navegador en localhost y tambien en la IP de red actual
if ($redInfo -and $redInfo.ip) {
    $urlIpFrontend = $redInfo.frontendUrl
    Write-Host " [4/4] Abriendo navegador en http://localhost:5173 y $urlIpFrontend ..." -ForegroundColor Cyan
    Start-Process "http://localhost:5173"
    Start-Sleep -Milliseconds 700
    Start-Process $urlIpFrontend
} else {
    Write-Host " [4/4] Abriendo navegador web en la PC (http://localhost:5173)..." -ForegroundColor Cyan
    Start-Process "http://localhost:5173"
}

# 11. Mostrar tarjeta informativa final
Write-Host ""
Write-Host "====================================================================" -ForegroundColor Green
Write-Host "                 SISTEMA LEVANTADO Y LISTO PARA USAR                " -ForegroundColor Black -BackgroundColor Green
Write-Host "====================================================================" -ForegroundColor Green
Write-Host ""
Write-Host "  1) EN ESTA PC (LOCALHOST - SIN AVISO 'NO SEGURO' + CAMARA ACTIVA):" -ForegroundColor White
Write-Host "     -> http://localhost:5173" -ForegroundColor Yellow
Write-Host ""
Write-Host "  2) EN TU IP DE RED LOCAL (AUTODETECTADA Y AUTOACTUALIZABLE):" -ForegroundColor White
if ($redInfo -and $redInfo.ip) {
    Write-Host "     Red actual : $($redInfo.red)" -ForegroundColor Cyan
    Write-Host "     Web (IP)   -> $($redInfo.frontendUrl)" -ForegroundColor Green -BackgroundColor Black
    Write-Host "     API (IP)   -> $($redInfo.backendUrl)" -ForegroundColor Yellow
    if ($redInfo.ips -and $redInfo.ips.Count -gt 1) {
        Write-Host "     Otras IPs activas en esta PC:" -ForegroundColor Gray
        foreach ($extra in $redInfo.ips) {
            if ($extra.ip -ne $redInfo.ip) {
                Write-Host "       - http://$($extra.ip):5173 ($($extra.interfaz))" -ForegroundColor Gray
            }
        }
    }
    Write-Host "     (Si cambias de Wi-Fi/Ethernet, el sistema detecta y actualiza la IP solo)" -ForegroundColor DarkCyan
    Write-Host "     (Si otro equipo en tu red no entra, ejecuta 1 vez: abrir_puerto_firewall_3000.bat)" -ForegroundColor DarkGray
} else {
    Write-Host "     -> No se detectó red LAN/Wi-Fi activa en este momento." -ForegroundColor DarkYellow
    Write-Host "     (Al conectarte a Wi-Fi o cable, el backend detectará tu nueva IP automáticamente)" -ForegroundColor Gray
}
Write-Host ""
Write-Host "  3) EN CELULARES POR NAVEGADOR (CANDADO HTTPS + CAMARA DNI ACTIVA):" -ForegroundColor White
if ($urlCelularSegura) {
    Write-Host "     -> $urlCelularSegura" -ForegroundColor Green -BackgroundColor Black
    Write-Host "     (Abre este enlace exacto en el navegador del celular para usar la cámara)" -ForegroundColor Cyan
} else {
    Write-Host "     -> Verifica tu conexión a Internet y vuelve a ejecutar 'iniciar_sistema.bat'" -ForegroundColor Cyan
}
Write-Host ""
Write-Host "--------------------------------------------------------------------" -ForegroundColor DarkGray
Write-Host "  CREDENCIALES DISPONIBLES:" -ForegroundColor White
Write-Host "   - Administrador : admin / AdminRezola2026!" -ForegroundColor Yellow
Write-Host "   - Vigilantes    : vigilante1 .. vigilante4 / Vigilante2026!" -ForegroundColor Yellow
Write-Host "   - Estadística   : estadistica / Estadistica2026!" -ForegroundColor Yellow
Write-Host "====================================================================" -ForegroundColor Green
Write-Host ""
Write-Host "  (Para detener el sistema ejecuta: .\detener_sistema.bat)" -ForegroundColor DarkGray
Write-Host ""
