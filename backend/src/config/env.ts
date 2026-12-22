import dotenv from 'dotenv';
import path from 'path';
import { z } from 'zod';

dotenv.config({ path: path.resolve(__dirname, '../../.env') });
dotenv.config();

// Definimos las variables de entorno necesarias con valores por defecto seguros para desarrollo y testing
const envSchema = z.object({
  HOST: z.string().default('0.0.0.0'),
  PORT: z.string().default('3000'),
  FRONTEND_PORT: z.string().default('5173'),
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  DB_SERVER: z.string().default('localhost'),
  DB_PORT: z.string().default('1433'),
  DB_USER: z.string().default('sa'),
  DB_PASSWORD: z.string().default(''),
  DB_NAME: z.string().default('RezV2'),
  JWT_SECRET: z.string().min(16, 'JWT_SECRET debe tener al menos 16 caracteres').default('clave_secreta_super_segura_para_desarrollo_rezola_2026'),
  JWT_EXPIRES_IN: z.string().default('8h'),
  HORA_FIN_VISITAS: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).default('18:00')
});

const parsedEnv = envSchema.safeParse(process.env);

if (!parsedEnv.success) {
  console.error('❌ Error de validación en variables de entorno:', parsedEnv.error.format());
  if (process.env.NODE_ENV !== 'test') {
    process.exit(1);
  }
}

export const env = parsedEnv.success
  ? parsedEnv.data
  : envSchema.parse({
      JWT_SECRET: 'clave_secreta_super_segura_para_desarrollo_rezola_2026'
    });
