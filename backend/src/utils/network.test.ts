import { detectarRedActual, obtenerEstadoRed } from './network';

describe('Utilidad de detección automática de red (network.ts)', () => {
  it('retorna una estructura válida con URLs localhost y puertos configurados', () => {
    const info = detectarRedActual(3000, 5173);

    expect(info.puertoBackend).toBe(3000);
    expect(info.puertoFrontend).toBe(5173);
    expect(info.localhostBackendUrl).toBe('http://localhost:3000');
    expect(info.localhostFrontendUrl).toBe('http://localhost:5173');
    expect(typeof info.red).toBe('string');
    expect(info.red.length).toBeGreaterThan(0);
    expect(Array.isArray(info.ips)).toBe(true);
    expect(info.actualizadoEn).toBeTruthy();

    if (info.ip) {
      expect(info.ip).toMatch(/^\d{1,3}(\.\d{1,3}){3}$/);
      expect(info.backendUrl).toBe(`http://${info.ip}:3000`);
      expect(info.frontendUrl).toBe(`http://${info.ip}:5173`);
    }
  });

  it('mantiene el estado en caché consistente al invocar obtenerEstadoRed', () => {
    const primero = obtenerEstadoRed(3000, 5173);
    const segundo = obtenerEstadoRed(3000, 5173);

    expect(segundo.ip).toBe(primero.ip);
    expect(segundo.red).toBe(primero.red);
  });
});
