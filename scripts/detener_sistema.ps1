# ==============================================================================
# Script para Detener el Sistema Rezola (Liberar Puertos 3000, 5173, 443 y 8443)
# ==============================================================================

Clear-Host
Write-Host "====================================================================" -ForegroundColor Yellow
Write-Host "        [REZOLA] DETENIENDO SISTEMA DE CONTROL DE ACCESOS          " -ForegroundColor Black -BackgroundColor Yellow
Write-Host "====================================================================" -ForegroundColor Yellow
Write-Host ""

function Detener-Puerto([int]$puerto, [string]$nombre) {
    $conns = Get-NetTCPConnection -LocalPort $puerto -ErrorAction SilentlyContinue
    if ($conns) {
        $pids = $conns | Select-Object -ExpandProperty OwningProcess -Unique
        foreach ($pidProc in $pids) {
            if ($pidProc -and $pidProc -ne 0) {
                try {
                    $pName = (Get-Process -Id $pidProc -ErrorAction SilentlyContinue).ProcessName
                    Stop-Process -Id $pidProc -Force -ErrorAction SilentlyContinue
                    Write-Host " [OK] Proceso $pName (PID $pidProc) detenido en puerto $puerto ($nombre)." -ForegroundColor Green
                } catch {
                    Write-Host " [!] No se pudo detener el proceso PID $pidProc." -ForegroundColor Red
                }
            }
        }
    } else {
        Write-Host " [-] El puerto $puerto ($nombre) ya esta libre." -ForegroundColor DarkGray
    }
}

Detener-Puerto 3000 "Backend API"
Detener-Puerto 5173 "Frontend Web"
Detener-Puerto 443 "Frontend HTTPS Anterior"
Detener-Puerto 8443 "Frontend Anterior"

$cf = Get-Process -Name "cloudflared" -ErrorAction SilentlyContinue
if ($cf) {
    Stop-Process -Name "cloudflared" -Force -ErrorAction SilentlyContinue
    Write-Host " [OK] Túnel de Cloudflare detenido." -ForegroundColor Green
}

Write-Host ""
Write-Host "====================================================================" -ForegroundColor Green
Write-Host "       [OK] Todos los servicios han sido detenidos correctamente.   " -ForegroundColor Green
Write-Host "====================================================================" -ForegroundColor Green
Write-Host ""
