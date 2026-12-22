import sql from 'mssql';
import { env } from './env';

// Configuración de la conexión a SQL Server
const dbConfig: sql.config = {
  user: env.DB_USER,
  password: env.DB_PASSWORD,
  database: env.DB_NAME,
  server: env.DB_SERVER,
  port: parseInt(env.DB_PORT, 10),
  pool: {
    max: 10,
    min: 0,
    idleTimeoutMillis: 30000
  },
  options: {
    encrypt: false, // False para desarrollo local; usar true en Azure/producción si hay certificados
    trustServerCertificate: true // Permite conexiones SSL locales auto-firmadas
  }
};

let poolPromise: Promise<sql.ConnectionPool> | null = null;

/**
 * Inicia la conexión a la base de datos SQL Server
 */
export const connectDB = async () => {
  try {
    if (!poolPromise) {
      poolPromise = sql.connect(dbConfig);
    }
    const pool = await poolPromise;
    console.log('✅ Conectado a SQL Server (RezV2)');
    return pool;
  } catch (error) {
    console.error('❌ Error conectando a SQL Server:', error);
    poolPromise = null;
    throw error;
  }
};

/**
 * Retorna el pool de conexión existente o lo crea si no existe
 */
export const getPool = async () => {
  if (!poolPromise) {
    return await connectDB();
  }
  return poolPromise;
};
