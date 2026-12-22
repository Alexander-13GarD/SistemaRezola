import { esJwtSecretInseguro } from './env';

describe('Validación de seguridad de JWT_SECRET (env.ts)', () => {
  it('detecta como inseguros los secretos vacíos, cortos, por defecto o placeholders', () => {
    expect(esJwtSecretInseguro(undefined)).toBe(true);
    expect(esJwtSecretInseguro('')).toBe(true);
    expect(esJwtSecretInseguro('corta123')).toBe(true);
    expect(esJwtSecretInseguro('clave_secreta_super_segura_para_desarrollo_rezola_2026')).toBe(true);
    expect(esJwtSecretInseguro('CAMBIAR_POR_CLAVE_SECRETA_SEGURA_MIN_16_CARACTERES')).toBe(true);
    expect(esJwtSecretInseguro('CHANGE_ME_1234567890')).toBe(true);
  });

  it('acepta un secreto aleatorio propio de 16+ caracteres', () => {
    expect(esJwtSecretInseguro('rZ9!kP2#vQ8$mX4@tL7^nW1&yB5*cH3')).toBe(false);
  });
});
