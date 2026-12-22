# Sistema de Control de Accesos — Hospital Regional Rezola

Sistema web, API REST y aplicación Android (Capacitor) para el control de accesos y visitas a pacientes hospitalizados en los módulos del Hospital Regional Rezola (**Medicina, Pediatría, Obstetricia y Cirugía**).

---

## Características principales

- **Registro ágil de entradas y salidas** mediante lectora de código de barras, cámara (escáner de DNI) o ingreso manual.
- **Monitoreo en tiempo real (SSE)** de visitantes presentes y control de aforo por módulo de hospitalización.
- **Control de roles y permisos (JWT):**
  - `ADMINISTRADOR`: gestión de usuarios, turnos operativos, vínculos familiares, monitoreo y auditoría.
  - `VIGILANTE`: registro de entradas/salidas en su módulo asignado y consulta de pacientes sugeridos.
  - `ESTADISTICA`: reportes agregados, historial y exportación a Excel.
- **Detección automática de red e IP local:** inicia simultáneamente en `localhost` y en la IP activa de tu red Wi-Fi/Ethernet, detectando cambios de red automáticamente sin edición manual.
- **Soporte móvil:** túnel HTTPS automático con Cloudflare (para uso de cámara desde navegador móvil) y proyecto Android con Capacitor para compilar la APK.

---

## Stack tecnológico

| Capa | Tecnologías |
|---|---|
| **Backend** | Node.js, Express, TypeScript, Zod, JWT, bcryptjs, `mssql` (SQL Server), Jest |
| **Frontend Web** | React 19, TypeScript, Vite, Tailwind CSS v4, `@zxing/browser` |
| **App Móvil** | Capacitor 6 (Android + puente nativo de autodetección de subred Wi-Fi) |
| **Base de Datos** | Microsoft SQL Server (`RezV2`: 18 tablas, vistas y 8 procedimientos almacenados) |

---

## Estructura del proyecto

```text
RezolaSistema/
├── backend/                     # API REST (Express + TypeScript + SQL Server)
│   ├── src/
│   │   ├── config/              # Variables de entorno (Zod) y conexión SQL Server
│   │   ├── controllers/         # Controladores HTTP
│   │   ├── middlewares/         # Autenticación JWT, roles y manejo de errores
│   │   ├── routes/              # Definición de rutas /api
│   │   ├── scripts/             # Seed inicial de módulos, turnos y usuarios
│   │   ├── services/            # Lógica de negocio, SSE y cierre automático de visitas
│   │   ├── types/               # Tipos TypeScript
│   │   └── utils/               # Detección y monitoreo automático de red/IP
│   └── .env.example
├── frontend/                    # Aplicación Web (React + Vite) y proyecto Android
│   ├── public/                  # Recursos públicos (logo)
│   ├── src/                     # Componentes, páginas, hooks, servicios y utilidades
│   ├── android/                 # Proyecto nativo Capacitor / Gradle
│   └── .env.example
├── database/                    # Scripts SQL oficiales de SQL Server (ejecutar en orden)
│   ├── 01_base_y_tablas.sql     # Crea BD RezV2, 18 tablas, índices y 2 vistas
│   ├── 02_catalogos.sql         # Usuario SQL, catálogos, módulos, usuarios y datos semilla
│   ├── 03_entrada_y_salida.sql  # 8 procedimientos almacenados de negocio
│   └── 04_consultas.sql         # Consultas de verificación (solo lectura)
├── scripts/                     # Scripts PowerShell y detector de red (Node.js)
├── iniciar_sistema.bat          # Levanta Backend + Frontend + Túnel HTTPS + Navegador
├── detener_sistema.bat          # Detiene procesos y libera puertos 3000 y 5173
├── probar_conexion.bat          # Diagnóstico de Node.js, red e integridad con SQL Server
├── abrir_puerto_firewall_3000.bat # Habilita puertos TCP 3000 y 5173 en Windows Firewall
└── generar_apk.bat              # Compila el frontend y genera RezolaAccesos.apk
```

---

## Requisitos previos

- **Windows 10 / 11** (para los lanzadores `.bat` y scripts PowerShell)
- **Node.js 18 o superior** (incluye `npm`)
- **Microsoft SQL Server 2012 o superior** + SQL Server Management Studio (SSMS)
- *(Opcional, solo para recompilar el APK)* **JDK 17** (`C:\Program Files\Java\jdk-17`) y **Android SDK** (`%LOCALAPPDATA%\Android\Sdk`)

---

## Instalación paso a paso (tras clonar el repositorio)

### 1. Crear la base de datos en SQL Server (SSMS)
Ejecuta los scripts de `database/` en el siguiente orden exacto:
1. `database/01_base_y_tablas.sql`
2. `database/02_catalogos.sql`
3. `database/03_entrada_y_salida.sql`
4. *(Opcional)* `database/04_consultas.sql` para comprobar que las tablas y catálogos se crearon correctamente.

### 2. Configurar variables de entorno
Copia las plantillas de ejemplo (si ejecutas `iniciar_sistema.bat`, `backend/.env` se crea automáticamente si no existe):

```powershell
Copy-Item backend\.env.example backend\.env
Copy-Item frontend\.env.example frontend\.env
```

Edita `backend/.env` con tus credenciales de SQL Server y una clave `JWT_SECRET` segura:

```env
HOST=0.0.0.0
PORT=3000
FRONTEND_PORT=5173
NODE_ENV=development

DB_SERVER=localhost
DB_PORT=1433
DB_USER=usuario_app
DB_PASSWORD=tu_contrasena_sql
DB_NAME=RezV2

JWT_SECRET=reemplazar_por_una_clave_segura_de_al_menos_16_caracteres
JWT_EXPIRES_IN=8h
```

### 3. Instalar dependencias y probar conexión
Puedes ejecutar `probar_conexion.bat` para validar Node.js, red local y SQL Server, o instalar de forma reproducible usando los lockfiles:

```powershell
cd backend && npm ci && npm run build
cd ..\frontend && npm ci
```

### 4. Habilitar Firewall (solo la primera vez)
Si deseas acceder desde otras PCs o celulares de tu misma red local mediante tu IP, ejecuta una vez como Administrador:

```bat
abrir_puerto_firewall_3000.bat
```
Esto habilita los puertos **TCP 3000** (API/APK) y **TCP 5173** (Frontend Web por IP).

---

## Ejecución del sistema

Haz doble clic en **`iniciar_sistema.bat`**. El script realiza todo automáticamente:
- Detecta tu red Wi-Fi / Ethernet activa y actualiza la IP en `backend/.env`.
- Instala dependencias si es la primera ejecución y compila el backend si hubo cambios.
- Levanta el **Backend** (`:3000`), el **Frontend** (`:5173`) y el túnel HTTPS de Cloudflare.
- Abre automáticamente:
  - **PC local:** `http://localhost:5173`
  - **Red local (IP autodetectada):** `http://<TU_IP>:5173` (API en `http://<TU_IP>:3000`)
  - **Celulares (navegador con cámara DNI):** enlace `https://*.trycloudflare.com` impreso en consola.

> Si cambias de red Wi-Fi o cable mientras el sistema está abierto, el monitor interno del backend detecta el cambio en ~5 segundos y actualiza automáticamente los endpoints `/api/network`, `/health` y `backend/.env`.

Para detener todos los servicios ejecuta **`detener_sistema.bat`**.

---

## Credenciales semilla (entorno de desarrollo/pruebas)

El script `backend/src/scripts/seed.ts` crea cuentas iniciales de demostración al arrancar:

| Rol | Usuario | Contraseña inicial |
|---|---|---|
| Administrador | `admin` | `AdminRezola2026!` |
| Vigilantes (4 módulos) | `vigilante1` .. `vigilante4` | `Vigilante2026!` |
| Estadística | `estadistica` | `Estadistica2026!` |

> **Importante para producción:** cambia todas las contraseñas por defecto y define un `JWT_SECRET` único y privado en `backend/.env` antes de usar el sistema en un entorno hospitalario real.

---

## Compilación de la APK Android

Para generar `RezolaAccesos.apk` con la IP detectada automáticamente:

```bat
generar_apk.bat
```

> El archivo `RezolaAccesos.apk` está excluido del control de versiones en `.gitignore`. Para distribuirlo en GitHub, súbelo como archivo adjunto en la sección **Releases** del repositorio.

---

## Comandos de desarrollo y pruebas

```powershell
# Backend
cd backend
npm run dev      # Modo desarrollo con recarga automática
npm run build    # Compila TypeScript a dist/
npm test         # Ejecuta pruebas unitarias con Jest

# Frontend
cd frontend
npm run dev      # Servidor Vite en 0.0.0.0:5173
npm run build    # Compila el bundle de producción en dist/
```
