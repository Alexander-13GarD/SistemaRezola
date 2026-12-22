import os from 'os'
import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

const VIRTUAL_IFACE_REGEX =
  /vethernet|\bwsl\b|hyper-v|vmware|virtualbox|vbox|docker|\bbr-|tailscale|zerotier|hamachi|radmin|openvpn|wireguard|\btap\b|\btun\b|bluetooth|loopback|pseudo|npcap|teredo|isatap|warp/i

function detectarIpLanFisica(): { ip: string | null; interfaz: string | null } {
  const interfaces = os.networkInterfaces()
  const candidatos: Array<{ ip: string; interfaz: string; score: number }> = []

  for (const [nombre, entradas] of Object.entries(interfaces)) {
    if (!entradas) continue
    for (const entrada of entradas) {
      const family = String(entrada.family)
      if ((family !== 'IPv4' && family !== '4') || entrada.internal) continue
      if (entrada.address.startsWith('127.') || entrada.address.startsWith('169.254.')) continue

      const virtual = VIRTUAL_IFACE_REGEX.test(nombre)
      let score = virtual ? -100 : 100
      if (/wi-?fi|wlan|wireless|inal[aá]mbric/i.test(nombre)) score += 20
      else if (/ethernet|lan|local area/i.test(nombre)) score += 15
      if (entrada.address.startsWith('192.168.')) score += 10
      else if (entrada.address.startsWith('10.') || /^172\.(1[6-9]|2\d|3[01])\./.test(entrada.address)) score += 5

      candidatos.push({ ip: entrada.address, interfaz: nombre, score })
    }
  }

  candidatos.sort((a, b) => b.score - a.score)
  const mejor = candidatos.find((c) => c.score > 0) || candidatos[0]
  return mejor ? { ip: mejor.ip, interfaz: mejor.interfaz } : { ip: null, interfaz: null }
}

function rezolaNetworkMonitorPlugin(): Plugin {
  return {
    name: 'rezola-network-monitor',
    configureServer(server) {
      let ultimoEstado = detectarIpLanFisica()
      const puerto = server.config.server.port || 5173

      server.httpServer?.once('listening', () => {
        if (ultimoEstado.ip) {
          console.log(
            `  ➜  Red activa (${ultimoEstado.interfaz}): http://${ultimoEstado.ip}:${puerto}/`
          )
        }
      })

      const timer = setInterval(() => {
        const actual = detectarIpLanFisica()
        if (actual.ip !== ultimoEstado.ip || actual.interfaz !== ultimoEstado.interfaz) {
          console.log('')
          console.log(
            `🔄 [Frontend] Cambio de red detectado: ${ultimoEstado.ip || 'sin IP'} -> ${actual.ip || 'solo localhost'} (${actual.interfaz || 'Local'})`
          )
          if (actual.ip) {
            console.log(`   ➜  Nueva URL en red: http://${actual.ip}:${puerto}/`)
          }
          console.log('')
          ultimoEstado = actual
        }
      }, 5000)

      if (typeof timer.unref === 'function') {
        timer.unref()
      }

      server.httpServer?.once('close', () => {
        clearInterval(timer)
      })
    },
  }
}

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    rezolaNetworkMonitorPlugin(),
  ],

  resolve: {
    alias: {
      '@': '/src',
    },
  },

  server: {
    host: '0.0.0.0',
    port: 5173,
    strictPort: true,
    allowedHosts: true,
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:3000',
        changeOrigin: true,
        secure: false,
      },
      '/health': {
        target: 'http://127.0.0.1:3000',
        changeOrigin: true,
        secure: false,
      },
    },
  },

  preview: {
    host: '0.0.0.0',
    port: 5173,
    strictPort: true,
    allowedHosts: true,
  },
})
