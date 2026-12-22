#!/usr/bin/env node
/**
 * Detector automático de red e IP LAN/Wi-Fi para Sistema Rezola.
 * - Identifica el adaptador físico activo (Wi-Fi o Ethernet), ignorando adaptadores virtuales
 *   (WSL, Hyper-V, vEthernet, VMware, VirtualBox, Docker, VPNs, Loopback, APIPA).
 * - Detecta el nombre de la red Wi-Fi (SSID) o perfil de red cuando está disponible.
 * - Con --sync actualiza automáticamente las variables de red en backend/.env y .tools/red_actual.json
 *   sin modificar credenciales ni configuración de base de datos.
 */

const os = require('os');
const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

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

function isPrivateIPv4(ip) {
  if (/^192\.168\.\d{1,3}\.\d{1,3}$/.test(ip)) return true;
  if (/^10\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(ip)) return true;
  const match172 = ip.match(/^172\.(\d{1,3})\.\d{1,3}\.\d{1,3}$/);
  if (match172) {
    const second = Number(match172[1]);
    return second >= 16 && second <= 31;
  }
  return false;
}

function isVirtualInterface(name) {
  return VIRTUAL_PATTERNS.some((regex) => regex.test(name));
}

function getWifiSsid() {
  if (process.platform !== 'win32') return null;
  try {
    const output = execSync('netsh wlan show interfaces', {
      encoding: 'utf8',
      timeout: 2000,
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    const lines = output.split(/\r?\n/);
    let connected = false;
    let ssid = null;
    for (const line of lines) {
      if (/^\s*(Estado|State)\s*:\s*(conectado|connected)/i.test(line)) {
        connected = true;
      }
      const match = line.match(/^\s*SSID\s*:\s*(.+)$/i);
      if (match && !/^\s*BSSID/i.test(line)) {
        const value = match[1].trim();
        if (value) ssid = value;
      }
    }
    return connected && ssid ? ssid : null;
  } catch {
    return null;
  }
}

function getDefaultGatewayIps() {
  const gatewaysByIp = new Map();
  if (process.platform !== 'win32') return gatewaysByIp;
  try {
    const output = execSync('ipconfig', {
      encoding: 'utf8',
      timeout: 2500,
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    const blocks = output.split(/\r?\n(?=\S)/);
    for (const block of blocks) {
      const ipv4Matches = block.match(/IPv4[^\r\n:]*:\s*(\d{1,3}(?:\.\d{1,3}){3})/gi) || [];
      const gwMatch = block.match(/(?:Puerta de enlace predeterminada|Default Gateway)[^\r\n:]*:\s*(\d{1,3}(?:\.\d{1,3}){3})/i);
      if (gwMatch && ipv4Matches.length > 0) {
        const gw = gwMatch[1];
        for (const m of ipv4Matches) {
          const ipOnly = m.match(/(\d{1,3}(?:\.\d{1,3}){3})/);
          if (ipOnly) {
            gatewaysByIp.set(ipOnly[1], gw);
          }
        }
      }
    }
  } catch {
    // Silencioso si ipconfig falla
  }
  return gatewaysByIp;
}

function detectNetwork(backendPort = 3000, frontendPort = 5173) {
  const interfaces = os.networkInterfaces();
  const gatewaysByIp = getDefaultGatewayIps();
  const wifiSsid = getWifiSsid();
  const candidates = [];

  for (const [name, entries] of Object.entries(interfaces)) {
    if (!entries) continue;
    for (const entry of entries) {
      const family = typeof entry.family === 'string' ? entry.family : String(entry.family);
      if (family !== 'IPv4' && family !== '4') continue;
      if (entry.internal) continue;
      if (entry.address.startsWith('127.') || entry.address.startsWith('169.254.')) continue;

      const virtual = isVirtualInterface(name);
      const hasGateway = gatewaysByIp.has(entry.address);
      const isWifi = /wi-?fi|wlan|wireless|inal[aá]mbric/i.test(name);
      const isEthernet = /ethernet|lan|local area|conexi[oó]n de [aá]rea local/i.test(name);

      let score = 0;
      if (!virtual) score += 100;
      else score -= 100;

      if (hasGateway) score += 80;
      if (isPrivateIPv4(entry.address)) score += 30;
      if (isWifi) score += 20;
      else if (isEthernet) score += 15;
      if (entry.address.startsWith('192.168.')) score += 10;

      candidates.push({
        ip: entry.address,
        interfaz: name,
        cidr: entry.cidr || `${entry.address}/24`,
        netmask: entry.netmask,
        gateway: gatewaysByIp.get(entry.address) || null,
        virtual,
        tipo: isWifi ? 'Wi-Fi' : isEthernet ? 'Ethernet' : virtual ? 'Virtual' : 'Red',
        score,
      });
    }
  }

  candidates.sort((a, b) => b.score - a.score);

  const physicalCandidates = candidates.filter((c) => !c.virtual);
  const primary = physicalCandidates[0] || candidates[0] || null;
  const ip = primary ? primary.ip : null;
  const subnet = ip ? ip.split('.').slice(0, 3).join('.') : null;

  let networkName = 'Solo local (sin red LAN/Wi-Fi)';
  if (primary) {
    if (primary.tipo === 'Wi-Fi' && wifiSsid) {
      networkName = `Wi-Fi: ${wifiSsid}`;
    } else {
      networkName = `${primary.interfaz} (${primary.tipo})`;
    }
  }

  return {
    ip,
    interfaz: primary ? primary.interfaz : null,
    tipo: primary ? primary.tipo : 'Local',
    ssid: primary && primary.tipo === 'Wi-Fi' ? wifiSsid : null,
    red: networkName,
    subred: subnet,
    gateway: primary ? primary.gateway : null,
    cidr: primary ? primary.cidr : null,
    ips: (physicalCandidates.length > 0 ? physicalCandidates : candidates).map((c) => ({
      ip: c.ip,
      interfaz: c.interfaz,
      tipo: c.tipo,
      gateway: c.gateway,
    })),
    puertoBackend: Number(backendPort),
    puertoFrontend: Number(frontendPort),
    backendUrl: ip ? `http://${ip}:${backendPort}` : `http://localhost:${backendPort}`,
    frontendUrl: ip ? `http://${ip}:${frontendPort}` : `http://localhost:${frontendPort}`,
    localhostBackendUrl: `http://localhost:${backendPort}`,
    localhostFrontendUrl: `http://localhost:${frontendPort}`,
    actualizadoEn: new Date().toISOString(),
  };
}

function upsertEnvKeys(envPath, updates) {
  if (!fs.existsSync(envPath)) return false;

  const original = fs.readFileSync(envPath, 'utf8');
  const eol = original.includes('\r\n') ? '\r\n' : '\n';
  const lines = original.split(/\r?\n/);
  const seen = new Set();

  const updatedLines = lines.map((line) => {
    const match = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=/);
    if (match && Object.prototype.hasOwnProperty.call(updates, match[1])) {
      const key = match[1];
      seen.add(key);
      return `${key}=${updates[key]}`;
    }
    return line;
  });

  const missingKeys = Object.keys(updates).filter((k) => !seen.has(k));
  if (missingKeys.length > 0) {
    if (updatedLines.length > 0 && updatedLines[updatedLines.length - 1].trim() !== '') {
      updatedLines.push('');
    }
    if (!original.includes('# Red local')) {
      updatedLines.push('# Red local (actualizado automáticamente al iniciar o cambiar de red)');
    }
    for (const key of missingKeys) {
      updatedLines.push(`${key}=${updates[key]}`);
    }
  }

  const nextContent = updatedLines.join(eol);
  if (nextContent !== original) {
    fs.writeFileSync(envPath, nextContent, 'utf8');
    return true;
  }
  return false;
}

function syncNetworkState(rootDir, info) {
  const backendEnvPath = path.join(rootDir, 'backend', '.env');
  const toolsDir = path.join(rootDir, '.tools');
  const statePath = path.join(toolsDir, 'red_actual.json');

  const envUpdates = {
    HOST: '0.0.0.0',
    FRONTEND_PORT: String(info.puertoFrontend),
    NETWORK_IP: info.ip || '127.0.0.1',
    NETWORK_NAME: info.red,
    BACKEND_URL: info.backendUrl,
    FRONTEND_URL: info.frontendUrl,
  };

  try {
    upsertEnvKeys(backendEnvPath, envUpdates);
  } catch {
    // No bloquear si .env no se puede escribir
  }

  try {
    if (!fs.existsSync(toolsDir)) {
      fs.mkdirSync(toolsDir, { recursive: true });
    }
    fs.writeFileSync(statePath, JSON.stringify(info, null, 2), 'utf8');
  } catch {
    // No bloquear si .tools no se puede escribir
  }
}

if (require.main === module) {
  const args = process.argv.slice(2);
  const shouldSync = args.includes('--sync');
  const rootDir = path.resolve(__dirname, '..');

  // Leer puertos actuales desde backend/.env si existen
  let backendPort = 3000;
  let frontendPort = 5173;
  const envFile = path.join(rootDir, 'backend', '.env');
  if (fs.existsSync(envFile)) {
    const raw = fs.readFileSync(envFile, 'utf8');
    const pMatch = raw.match(/^\s*PORT\s*=\s*(\d+)/m);
    const fpMatch = raw.match(/^\s*FRONTEND_PORT\s*=\s*(\d+)/m);
    if (pMatch) backendPort = Number(pMatch[1]);
    if (fpMatch) frontendPort = Number(fpMatch[1]);
  }

  const info = detectNetwork(backendPort, frontendPort);
  if (shouldSync) {
    syncNetworkState(rootDir, info);
  }

  process.stdout.write(JSON.stringify(info));
}

module.exports = { detectNetwork, syncNetworkState, upsertEnvKeys };
