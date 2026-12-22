# ==============================================================================
# Script de Diagnostico y Prueba de Conexion - Rezola (SQL Server y Sistema)
# ==============================================================================

$root = Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path)
$backendDir = Join-Path $root "backend"
$envFile = Join-Path $backendDir ".env"

Clear-Host
Write-Host "====================================================================" -ForegroundColor Cyan
Write-Host "       [REZOLA] DIAGNÓSTICO DEL SISTEMA Y CONEXIÓN A SQL SERVER     " -ForegroundColor Yellow -BackgroundColor DarkBlue
Write-Host "====================================================================" -ForegroundColor Cyan
Write-Host ""

# 1. Comprobar Node.js
Write-Host "1. Verificando Node.js..." -NoNewline
try {
    $nodeVer = node -v
    Write-Host " [OK] Instalado: $nodeVer" -ForegroundColor Green
} catch {
    Write-Host " [ERROR] Node.js no está instalado o no está en el PATH." -ForegroundColor Red
    Write-Host "   -> Descárgalo e instálalo desde: https://nodejs.org/" -ForegroundColor Yellow
    exit 1
}

# 2. Comprobar archivos .env
Write-Host "2. Verificando backend/.env..." -NoNewline
if (Test-Path $envFile) {
    Write-Host " [OK] Encontrado" -ForegroundColor Green
} else {
    Write-Host " [AVISO] No existe backend/.env. Creándolo desde .env.example..." -ForegroundColor Yellow
    Copy-Item (Join-Path $backendDir ".env.example") $envFile
    Write-Host "   -> Creado. Edita DB_USER y DB_PASSWORD en backend/.env con tu acceso a SQL Server." -ForegroundColor Gray
}
$envRawCheck = Get-Content $envFile -Raw -ErrorAction SilentlyContinue
if ($envRawCheck -match 'DB_PASSWORD\s*=\s*CAMBIA_ESTA_CONTRASENA') {
    Write-Host "   [!] AVISO: DB_PASSWORD todavía tiene el valor de ejemplo 'CAMBIA_ESTA_CONTRASENA'." -ForegroundColor Yellow
    Write-Host "       Cámbialo en backend/.env (si ejecutaste 02_catalogos.sql sin cambios, usuario_app usa '12345')." -ForegroundColor Gray
}

# 3. Comprobar node_modules
Write-Host "3. Verificando librerías (node_modules)..." -NoNewline
$bModules = Join-Path $backendDir "node_modules"
$fModules = Join-Path $root "frontend\node_modules"
if ((Test-Path $bModules) -and (Test-Path $fModules)) {
    Write-Host " [OK] Instaladas" -ForegroundColor Green
} else {
    Write-Host " [AVISO] Faltan librerías. Ejecuta 'npm install' en backend y frontend." -ForegroundColor Yellow
}

# 3.5 Detectar red e IP actual
$detectorRedScript = Join-Path $root "scripts\detectar_red.js"
Write-Host "3.5 Verificando red local e IP actual..." -NoNewline
if (Test-Path $detectorRedScript) {
    try {
        $redJson = node "`"$detectorRedScript`"" --sync 2>$null
        if ($redJson) {
            $redInfo = $redJson | ConvertFrom-Json
            if ($redInfo.ip) {
                Write-Host " [OK] $($redInfo.red) -> $($redInfo.ip)" -ForegroundColor Green
                Write-Host "   -> Web en red: $($redInfo.frontendUrl) | API: $($redInfo.backendUrl)" -ForegroundColor Gray
            } else {
                Write-Host " [AVISO] Sin red LAN/Wi-Fi activa (solo localhost)" -ForegroundColor Yellow
            }
        }
    } catch {
        Write-Host " [AVISO] No se pudo consultar la red" -ForegroundColor Yellow
    }
}

# 4. Probar conexión real a SQL Server mediante Node.js
Write-Host "4. Probando conexión con Microsoft SQL Server..." -ForegroundColor Cyan

$testScript = @"
const sql = require('mssql');
require('dotenv').config({ path: '$($envFile.Replace('\', '/'))' });

const config = {
  user: process.env.DB_USER || 'sa',
  password: process.env.DB_PASSWORD || '',
  server: process.env.DB_SERVER || 'localhost',
  database: process.env.DB_NAME || 'RezV2',
  port: parseInt(process.env.DB_PORT || '1433', 10),
  options: {
    encrypt: false,
    trustServerCertificate: true
  }
};

async function test() {
  try {
    console.log('   Intentando conectar a ' + config.server + ':' + config.port + ' con usuario ' + config.user + '...');
    const pool = await sql.connect(config);
    console.log('   [EXITO] Conexión establecida con SQL Server.');
    
    // Verificar tablas
    const res = await pool.request().query("SELECT COUNT(*) AS total FROM INFORMATION_SCHEMA.TABLES WHERE TABLE_SCHEMA = 'dbo'");
    console.log('   [EXITO] Tablas encontradas en ' + config.database + ': ' + res.recordset[0].total);
    
    // Verificar usuarios
    try {
      const uRes = await pool.request().query("SELECT nombre_usuario, activo FROM dbo.Usuario");
      console.log('   [EXITO] Usuarios registrados: ' + uRes.recordset.map(u => u.nombre_usuario).join(', '));
    } catch {
      console.log('   [AVISO] La tabla Usuario aún no tiene registros o no existe.');
    }
    
    process.exit(0);
  } catch (err) {
    console.error('   [FALLO] ' + err.message);
    process.exit(1);
  }
}
test();
"@

$tempTestFile = Join-Path $backendDir "_test_db.js"
[System.IO.File]::WriteAllText($tempTestFile, $testScript)

try {
    $out = node $tempTestFile 2>&1
    Write-Host $out
    if ($LASTEXITCODE -eq 0) {
        Write-Host ""
        Write-Host "====================================================================" -ForegroundColor Green
        Write-Host " [OK] TODO ESTÁ LISTO. Puedes iniciar con iniciar_sistema.bat        " -ForegroundColor Green
        Write-Host "====================================================================" -ForegroundColor Green
    } else {
        Write-Host ""
        Write-Host "====================================================================" -ForegroundColor Red
        Write-Host " [!] ATENCIÓN: SQL SERVER NO RESPONDIÓ. REVISA ESTOS 3 PUNTOS:       " -ForegroundColor Yellow
        Write-Host "====================================================================" -ForegroundColor Red
        Write-Host "  1. ¿Tu SQL Server usa contraseña? Abre backend/.env y ponla en:" -ForegroundColor White
        Write-Host "     DB_PASSWORD=tu_contraseña" -ForegroundColor Yellow
        Write-Host "  2. ¿El servicio SQL Server está iniciado? Abre Services y verifica." -ForegroundColor White
        Write-Host "  3. ¿Ejecutaste los scripts en SQL Server? Debes ejecutar en SSMS:" -ForegroundColor White
        Write-Host "     - database/01_base_y_tablas.sql" -ForegroundColor Gray
        Write-Host "     - database/02_catalogos.sql" -ForegroundColor Gray
        Write-Host "     - database/03_entrada_y_salida.sql" -ForegroundColor Gray
    }
} finally {
    if (Test-Path $tempTestFile) {
        Remove-Item $tempTestFile -Force -ErrorAction SilentlyContinue
    }
}

Write-Host ""

