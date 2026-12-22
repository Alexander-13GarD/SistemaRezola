import os from 'os';
import fs from 'fs';
import path from 'path';
import { execSync } from 'child_process';

export interface InterfazIpInfo {
  ip: string;
  interfaz: string;
  tipo: string;
  gateway: string | null;
}

export interface InfoRedActual {
  ip: string | null;
  interfaz: string | null;
  tipo: string;
  ssid: string | null;
  red: string;
  subred: string | null;
  gateway: string | null;
  cidr: string | null;
  ips: InterfazIpInfo[];
  puertoBackend: number;
  puertoFrontend: number;
  backendUrl: string;
  frontendUrl: string;
  localhostBackendUrl: string;
  localhostFrontendUrl: string;
  actualizadoEn: string;
}

const VIRTUAL_PATTERNS = [
  /vethernet/i,
  /\bwsl\b/i,
  /hyper-v/i,
  /vmware/i,
  /virtualbox/i,
  /vbox/i,
  /docker/i,
  /\bbr-/i,
  /tailscale/i,
  /zerotier/i,
  /hamachi/i,
  /radmin/i,
  /openvpn/i,
  /wireguard/i,
  /\btap\b/i,
  /\btun\b/i,
  /bluetooth/i,
  /loopback/i,
  /pseudo/i,
  /npcap/i,
  /teredo/i,
  /isatap/i,
  /nordlynx/i,
  /proton/i,
  /cloudflare/i,
  /warp/i,
];

function esIpv4Privada(ip: string): boolean {
  if (/^192\.168\.\d{1,3}\.\d{1,3}$/.test(ip)) return true;
  if (/^10\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(ip)) return true;
  const match172 = ip.match(/^172\.(\d{1,3})\.\d{1,3}\.\d{1,3}$/);
  if (match172) {
    const second = Number(match172[1]);
    return second >= 16 && second <= 31;
  }
  return false;
}

function esInterfazVirtual(nombre: string): boolean {
  return VIRTUAL_PATTERNS.some((regex) => regex.test(nombre));
}

function obtenerSsidWifi(): string | null {
  if (process.platform !== 'win32') return null;
  try {
    const output = execSync('netsh wlan show interfaces', {
      encoding: 'utf8',
      timeout: 1800,
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    const lines = output.split(/\r?\n/);
    let conectado = false;
    let ssid: string | null = null;
    for (const line of lines) {
      if (/^\s*(Estado|State)\s*:\s*(conectado|connected)/i.test(line)) {
        conectado = true;
      }
      const match = line.match(/^\s*SSID\s*:\s*(.+)$/i);
      if (match && !/^\s*BSSID/i.test(line)) {
        const value = match[1].trim();
        if (value) ssid = value;
      }
    }
    return conectado && ssid ? ssid : null;
  } catch {
    return null;
  }
}

function obtenerGatewaysPorIp(): Map<string, string> {
  const gateways = new Map<string, string>();
  if (process.platform !== 'win32') return gateways;
  try {
    const output = execSync('ipconfig', {
      encoding: 'utf8',
      timeout: 2000,
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    const blocks = output.split(/\r?\n(?=\S)/);
    for (const block of blocks) {
      const ipv4Matches = block.match(/IPv4[^\r\n:]*:\s*(\d{1,3}(?:\.\d{1,3}){3})/gi) || [];
      const gwMatch = block.match(
        /(?:Puerta de enlace predeterminada|Default Gateway)[^\r\n:]*:\s*(\d{1,3}(?:\.\d{1,3}){3})/i
      );
      if (gwMatch && ipv4Matches.length > 0) {
        const gw = gwMatch[1];
        for (const m of ipv4Matches) {
          const ipOnly = m.match(/(\d{1,3}(?:\.\d{1,3}){3})/);
          if (ipOnly) {
            gateways.set(ipOnly[1], gw);
          }
        }
      }
    }
  } catch {
    // Silencioso si ipconfig no está disponible
  }
  return gateways;
}

/**
 * Calcula una firma rápida usando solo os.networkInterfaces() (sin subprocesos)
 * para detectar cambios de red/IP con costo casi cero.
 */
function obtenerFirmaInterfaces(): string {
  const interfaces = os.networkInterfaces();
  const partes: string[] = [];
  for (const [nombre, entradas] of Object.entries(interfaces)) {
    if (!entradas) continue;
    for (const e of entradas) {
      const family = String(e.family);
      if ((family === 'IPv4' || family === '4') && !e.internal && !e.address.startsWith('169.254.')) {
        partes.push(`${nombre}:${e.address}`);
      }
    }
  }
  partes.sort();
  return partes.join('|');
}

export function detectarRedActual(puertoBackend = 3000, puertoFrontend = 5173): InfoRedActual {
  const interfaces = os.networkInterfaces();
  const gatewaysPorIp = obtenerGatewaysPorIp();
  const ssidWifi = obtenerSsidWifi();

  interface Candidato {
    ip: string;
    interfaz: string;
    cidr: string;
    gateway: string | null;
    virtual: boolean;
    tipo: string;
    score: number;
  }

  const candidatos: Candidato[] = [];

  for (const [nombre, entradas] of Object.entries(interfaces)) {
    if (!entradas) continue;
    for (const entrada of entradas) {
      const family = String(entrada.family);
      if (family !== 'IPv4' && family !== '4') continue;
      if (entrada.internal) continue;
      if (entrada.address.startsWith('127.') || entrada.address.startsWith('169.254.')) continue;

      const virtual = esInterfazVirtual(nombre);
      const tieneGateway = gatewaysPorIp.has(entrada.address);
      const esWifi = /wi-?fi|wlan|wireless|inal[aá]mbric/i.test(nombre);
      const esEthernet = /ethernet|lan|local area|conexi[oó]n de [aá]rea local/i.test(nombre);

      let score = 0;
      if (!virtual) score += 100;
      else score -= 100;

      if (tieneGateway) score += 80;
      if (esIpv4Privada(entrada.address)) score += 30;
      if (esWifi) score += 20;
      else if (esEthernet) score += 15;
      if (entrada.address.startsWith('192.168.')) score += 10;

      candidatos.push({
        ip: entrada.address,
        interfaz: nombre,
        cidr: entrada.cidr || `${entrada.address}/24`,
        gateway: gatewaysPorIp.get(entrada.address) || null,
        virtual,
        tipo: esWifi ? 'Wi-Fi' : esEthernet ? 'Ethernet' : virtual ? 'Virtual' : 'Red',
        score,
      });
    }
  }

  candidatos.sort((a, b) => b.score - a.score);

  const fisicos = candidatos.filter((c) => !c.virtual);
  const principal = fisicos[0] || candidatos[0] || null;
  const ip = principal ? principal.ip : null;
  const subred = ip ? ip.split('.').slice(0, 3).join('.') : null;

  let nombreRed = 'Solo local (sin red LAN/Wi-Fi)';
  if (principal) {
    if (principal.tipo === 'Wi-Fi' && ssidWifi) {
      nombreRed = `Wi-Fi: ${ssidWifi}`;
    } else {
      nombreRed = `${principal.interfaz} (${principal.tipo})`;
    }
  }

  return {
    ip,
    interfaz: principal ? principal.interfaz : null,
    tipo: principal ? principal.tipo : 'Local',
    ssid: principal && principal.tipo === 'Wi-Fi' ? ssidWifi : null,
    red: nombreRed,
    subred,
    gateway: principal ? principal.gateway : null,
    cidr: principal ? principal.cidr : null,
    ips: (fisicos.length > 0 ? fisicos : candidatos).map((c) => ({
      ip: c.ip,
      interfaz: c.interfaz,
      tipo: c.tipo,
      gateway: c.gateway,
    })),
    puertoBackend,
    puertoFrontend,
    backendUrl: ip ? `http://${ip}:${puertoBackend}` : `http://localhost:${puertoBackend}`,
    frontendUrl: ip ? `http://${ip}:${puertoFrontend}` : `http://localhost:${puertoFrontend}`,
    localhostBackendUrl: `http://localhost:${puertoBackend}`,
    localhostFrontendUrl: `http://localhost:${puertoFrontend}`,
    actualizadoEn: new Date().toISOString(),
  };
}

function actualizarClavesEnv(envPath: string, updates: Record<string, string>): boolean {
  if (!fs.existsSync(envPath)) return false;

  const original = fs.readFileSync(envPath, 'utf8');
  const eol = original.includes('\r\n') ? '\r\n' : '\n';
  const lines = original.split(/\r?\n/);
  const vistos = new Set<string>();

  const actualizadas = lines.map((line) => {
    const match = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=/);
    if (match && Object.prototype.hasOwnProperty.call(updates, match[1])) {
      const key = match[1];
      vistos.add(key);
      return `${key}=${updates[key]}`;
    }
    return line;
  });

  const faltantes = Object.keys(updates).filter((k) => !vistos.has(k));
  if (faltantes.length > 0) {
    if (actualizadas.length > 0 && actualizadas[actualizadas.length - 1].trim() !== '') {
      actualizadas.push('');
    }
    if (!original.includes('# Red local')) {
      actualizadas.push('# Red local (actualizado automáticamente al iniciar o cambiar de red)');
    }
    for (const key of faltantes) {
      actualizadas.push(`${key}=${updates[key]}`);
    }
  }

  const siguiente = actualizadas.join(eol);
  if (siguiente !== original) {
    fs.writeFileSync(envPath, siguiente, 'utf8');
    return true;
  }
  return false;
}

export function sincronizarArchivoRed(info: InfoRedActual): void {
  const backendDir = path.resolve(__dirname, '../..');
  const rootDir = path.resolve(backendDir, '..');
  const envPath = path.join(backendDir, '.env');
  const toolsDir = path.join(rootDir, '.tools');
  const statePath = path.join(toolsDir, 'red_actual.json');

  try {
    actualizarClavesEnv(envPath, {
      HOST: '0.0.0.0',
      FRONTEND_PORT: String(info.puertoFrontend),
      NETWORK_IP: info.ip || '127.0.0.1',
      NETWORK_NAME: info.red,
      BACKEND_URL: info.backendUrl,
      FRONTEND_URL: info.frontendUrl,
    });
  } catch {
    // Ignorar errores de escritura en entornos de solo lectura
  }

  try {
    if (!fs.existsSync(toolsDir)) {
      fs.mkdirSync(toolsDir, { recursive: true });
    }
    fs.writeFileSync(statePath, JSON.stringify(info, null, 2), 'utf8');
  } catch {
    // Ignorar si .tools no está disponible
  }
}

let estadoRedCache: InfoRedActual | null = null;
let firmaAnterior: string | null = null;
let timerMonitor: NodeJS.Timeout | null = null;

export function obtenerEstadoRed(puertoBackend = 3000, puertoFrontend = 5173): InfoRedActual {
  const firmaActual = obtenerFirmaInterfaces();
  if (!estadoRedCache || firmaActual !== firmaAnterior) {
    firmaAnterior = firmaActual;
    estadoRedCache = detectarRedActual(puertoBackend, puertoFrontend);
  }
  return estadoRedCache;
}

export function iniciarMonitorRed(
  puertoBackend = 3000,
  puertoFrontend = 5173,
  intervaloMs = 5000
): InfoRedActual {
  const inicial = obtenerEstadoRed(puertoBackend, puertoFrontend);
  sincronizarArchivoRed(inicial);

  if (timerMonitor) {
    clearInterval(timerMonitor);
  }

  timerMonitor = setInterval(() => {
    const firmaActual = obtenerFirmaInterfaces();
    if (firmaActual === firmaAnterior) return;

    const previo = estadoRedCache;
    firmaAnterior = firmaActual;
    const nuevo = detectarRedActual(puertoBackend, puertoFrontend);
    estadoRedCache = nuevo;
    sincronizarArchivoRed(nuevo);

    const cambioIp = previo?.ip !== nuevo.ip || previo?.red !== nuevo.red;
    if (cambioIp) {
      console.log('');
      console.log('================================================================');
      console.log('🔄 [RED] Cambio de red detectado automáticamente');
      console.log(`   Red anterior : ${previo?.red || 'Ninguna'} (${previo?.ip || 'N/A'})`);
      console.log(`   Red actual   : ${nuevo.red} (${nuevo.ip || 'Solo localhost'})`);
      console.log(`   Web Local    : ${nuevo.localhostFrontendUrl}`);
      if (nuevo.ip) {
        console.log(`   Web en Red   : ${nuevo.frontendUrl}`);
        console.log(`   API en Red   : ${nuevo.backendUrl}`);
      }
      console.log('   ✔ Configuración (.env y estado de red) actualizada sin cambios manuales.');
      console.log('================================================================');
      console.log('');
    }
  }, intervaloMs);

  // No impedir que el proceso de Node termine limpiamente
  if (typeof timerMonitor.unref === 'function') {
    timerMonitor.unref();
  }

  return inicial;
}
