import dotenv from 'dotenv';
import path from 'path';
import { z } from 'zod';

dotenv.config({ path: path.resolve(__dirname, '../../.env') });
dotenv.config();

const DEV_FALLBACK_JWT_SECRET = 'clave_secreta_super_segura_para_desarrollo_rezola_2026';

export function esJwtSecretInseguro(secret: string | undefined): boolean {
  if (!secret || secret.trim().length < 16) return true;
  const valor = secret.trim();
  return (
    valor === DEV_FALLBACK_JWT_SECRET ||
    /^CAMBIAR_POR_/i.test(valor) ||
    /^CHANGE_ME/i.test(valor)
  );
}

// Definimos las variables de entorno necesarias con valores por defecto seguros para desarrollo y testing
const envSchema = z.object({
  HOST: z.string().default('0.0.0.0'),
  PORT: z.string().default('3000'),
  FRONTEND_PORT: z.string().default('5173'),
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  CORS_ORIGIN: z.string().default('*'),
  DB_SERVER: z.string().default('localhost'),
  DB_PORT: z.string().default('1433'),
  DB_USER: z.string().default('sa'),
  DB_PASSWORD: z.string().default(''),
  DB_NAME: z.string().default('RezV2'),
  JWT_SECRET: z
    .string()
    .min(16, 'JWT_SECRET debe tener al menos 16 caracteres')
    .default(DEV_FALLBACK_JWT_SECRET),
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
      JWT_SECRET: DEV_FALLBACK_JWT_SECRET
    });

if (env.NODE_ENV === 'production' && esJwtSecretInseguro(process.env.JWT_SECRET)) {
  console.error(
    '❌ [SEGURIDAD] En NODE_ENV=production debes configurar un JWT_SECRET propio y seguro (mín. 16 caracteres) en backend/.env.'
  );
  process.exit(1);
}
