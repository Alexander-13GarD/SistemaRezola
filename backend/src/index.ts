import express from 'express';
import cors from 'cors';
import { env } from './config/env';
import { connectDB } from './config/db';
import { errorHandler } from './middlewares/errorHandler';
import apiRoutes from './routes';
import { iniciarPlanificadorCierreVisitas } from './services/cierreVisitas.service';
import { iniciarMonitorRed, obtenerEstadoRed } from './utils/network';

const app = express();
const PORT = Number(env.PORT);
const FRONTEND_PORT = Number(env.FRONTEND_PORT);

// Middlewares globales
app.use((req, res, next) => {
  if (req.headers['access-control-request-private-network']) {
    res.setHeader('Access-Control-Allow-Private-Network', 'true');
  }
  next();
});
const corsOriginConfig = (env.CORS_ORIGIN || '*').trim();
const corsOrigin =
  corsOriginConfig === '*'
    ? '*'
    : corsOriginConfig.split(',').map((o) => o.trim()).filter(Boolean);

app.use(cors({
  origin: corsOrigin, // '*' en desarrollo (Web, Túnel HTTPS y APK Android); restringible vía CORS_ORIGIN en producción
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization']
}));
app.use(express.json()); // Parsing de body en JSON

// Endpoint de monitoreo de vida: GET /health
app.get('/health', async (req, res) => {
  let dbStatus = 'disconnected';
  try {
    const pool = await connectDB();
    if (pool.connected) {
      dbStatus = 'connected';
    }
  } catch (error) {
    dbStatus = 'error';
  }

  res.json({
    status: 'ok',
    app: 'rezola-backend',
    timestamp: new Date().toISOString(),
    env: env.NODE_ENV,
    database: dbStatus,
    network: obtenerEstadoRed(PORT, FRONTEND_PORT)
  });
});

// Endpoint público de información de red en tiempo real (auto-detecta cambios de Wi-Fi / Ethernet)
app.get('/api/network', (req, res) => {
  res.json(obtenerEstadoRed(PORT, FRONTEND_PORT));
});

// Endpoint de preparación (RF B23): GET /health/ready -> 503 si SQL Server no responde
app.get('/health/ready', async (req, res) => {
  try {
    const pool = await connectDB();
    await pool.request().query('SELECT 1 AS ready');
    return res.status(200).json({
      status: 'ready',
      timestamp: new Date().toISOString(),
      database: 'connected'
    });
  } catch {
    return res.status(503).json({
      status: 'not_ready',
      timestamp: new Date().toISOString(),
      database: 'unavailable'
    });
  }
});

// Montaje de las rutas principales de la API
app.use('/api', apiRoutes);

// Manejo centralizado de errores (Debe ser el último middleware inyectado)
app.use(errorHandler);

// Iniciar servidor HTTP y base de datos
const startServer = async () => {
  try {
    // Comprobar la BD antes de levantar el puerto HTTP
    await connectDB();

    const onListening = () => {
      const redActual = iniciarMonitorRed(PORT, FRONTEND_PORT);
      console.log(`🚀 Servidor Backend activo en todas las interfaces (puerto ${PORT})`);
      console.log(`   ├─ Localhost : ${redActual.localhostBackendUrl}`);
      if (redActual.ip) {
        console.log(`   ├─ Red actual: ${redActual.red}`);
        console.log(`   ├─ API en IP : ${redActual.backendUrl}`);
        console.log(`   └─ Web en IP : ${redActual.frontendUrl}`);
      } else {
        console.log('   └─ Red actual: Solo local (sin adaptador LAN/Wi-Fi activo)');
      }
      iniciarPlanificadorCierreVisitas();
    };

    const hostConfig = (env.HOST || '0.0.0.0').trim();
    if (!hostConfig || hostConfig === '0.0.0.0' || hostConfig === 'auto') {
      // Sin host explícito escucha en dual-stack (IPv6 localhost ::1 + todas las IPv4: 127.0.0.1 y LAN/Wi-Fi)
      app.listen(PORT, onListening);
    } else {
      app.listen(PORT, hostConfig, onListening);
    }
  } catch (error) {
    console.error('❌ El servidor abortó su inicio porque no hay conexión a la base de datos.');
    process.exit(1);
  }
};

startServer();
