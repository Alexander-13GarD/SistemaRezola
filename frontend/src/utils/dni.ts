import { TipoDocumento } from '../types/api'

export type ResultadoDni = {
  documento: string
  tipo: TipoDocumento
  nombres?: string
  apellidos?: string
}

/**
 * Corrige y repara de forma inteligente problemas de codificación (mojibake, Latin-1 a UTF-8
 * o caracteres de reemplazo por decodificación errónea de códigos PDF417).
 */
export function repararAcentosYCodificacion(texto: string): string {
  if (!texto) return ''

  let s = texto

  // 1. Corregir mojibake típico UTF-8 leído como ISO-8859-1
  try {
    if (/[\u00C0-\u00FF]/.test(s)) {
      s = decodeURIComponent(escape(s))
    }
  } catch {
    // Si falla el unescape, continuar con reemplazos selectivos
  }

  // 2. Corregir caracteres corruptos comunes (secuencias de 2 bytes antes que individuales)
  s = s
    .replace(/Ã¡/g, 'á')
    .replace(/Ã©/g, 'é')
    .replace(/Ã­/g, 'í')
    .replace(/Ã³/g, 'ó')
    .replace(/Ãº/g, 'ú')
    .replace(/Ã±/g, 'ñ')
    .replace(/Ã\u0081/g, 'Á')
    .replace(/Ã\u0089|Ã‰/g, 'É')
    .replace(/Ã\u008D/g, 'Í')
    .replace(/Ã\u0093|Ã"/g, 'Ó')
    .replace(/Ã\u009A|Ãš/g, 'Ú')
    .replace(/Ã\u0091|Ã‘/g, 'Ñ')

  // 3. Reparación de apellidos y nombres con caracter de reemplazo (\uFFFD o )
  s = s
    .replace(/Ram[\uFFFD]rez/gi, 'Ramírez')
    .replace(/Gonz[\uFFFD]lez/gi, 'González')
    .replace(/P[\uFFFD]rez/gi, 'Pérez')
    .replace(/Rodr[\uFFFD]guez/gi, 'Rodríguez')
    .replace(/S[\uFFFD]nchez/gi, 'Sánchez')
    .replace(/D[\uFFFD]az/gi, 'Díaz')
    .replace(/Mart[\uFFFD]nez/gi, 'Martínez')
    .replace(/Garc[\uFFFD]a/gi, 'García')
    .replace(/L[\uFFFD]pez/gi, 'López')
    .replace(/Hern[\uFFFD]ndez/gi, 'Hernández')
    .replace(/Jim[\uFFFD]nez/gi, 'Jiménez')
    .replace(/V[\uFFFD]squez/gi, 'Vásquez')
    .replace(/Pe[\uFFFD]a/gi, 'Peña')
    .replace(/Mu[\uFFFD]oz/gi, 'Muñoz')
    .replace(/N[\uFFFD][\uFFFD]ez/gi, 'Núñez')
    .replace(/Guti[\uFFFD]rrez/gi, 'Gutiérrez')
    .replace(/[\uFFFD]/g, '') // Eliminar cualquier caracter de reemplazo residual

  return s.trim()
}

/**
 * Normaliza y formatea el nombre completo asegurando acentuación correcta.
 */
export function formatearNombrePersona(nombres?: string | null, apellidos?: string | null): string {
  const n = repararAcentosYCodificacion(nombres || '')
  const a = repararAcentosYCodificacion(apellidos || '')
  return `${n} ${a}`.trim()
}

/**
 * Emite un pitido de confirmación sonora estilo escáner industrial
 * y vibración táctil si el dispositivo lo soporta.
 */
export function sonarBeepConfirmacion(): void {
  try {
    const AudioContextClass = window.AudioContext || (window as any).webkitAudioContext
    if (AudioContextClass) {
      const audioCtx = new AudioContextClass()
      const osc = audioCtx.createOscillator()
      const gain = audioCtx.createGain()
      osc.type = 'sine'
      osc.frequency.setValueAtTime(1046.5, audioCtx.currentTime) // Nota C6 (pitido agudo y claro de lectora)
      gain.gain.setValueAtTime(0.15, audioCtx.currentTime)
      gain.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + 0.12)
      osc.connect(gain)
      gain.connect(audioCtx.destination)
      osc.onended = () => {
        audioCtx.close().catch(() => {})
      }
      osc.start()
      osc.stop(audioCtx.currentTime + 0.12)
    }
  } catch {
    // Silencio si las políticas de audio del navegador lo restringen
  }

  try {
    if (typeof navigator !== 'undefined' && navigator.vibrate) {
      navigator.vibrate(60)
    }
  } catch {
    // Ignorar si no está soportado
  }
}

/**
 * Extrae y normaliza de forma robusta el número de documento peruano (DNI, CE, Pasaporte)
 * a partir de la salida de una cámara o pistola lectora de código de barras (PDF417, Code128, QR, MRZ).
 */
export function procesarCodigoDniPeru(textoCrudo: string): ResultadoDni {
  if (!textoCrudo) {
    return { documento: '', tipo: 'DNI' }
  }

  const limpio = textoCrudo.trim()

  // 1. Detección de MRZ (DNI Electrónico / Pasaporte ICAO): ej. I<PER12345678 o IDPER12345678
  const matchMrz = limpio.match(/(?:IDPER|I<PER|PER)\s*([0-9]{8})/i)
  if (matchMrz && matchMrz[1]) {
    return { documento: matchMrz[1], tipo: 'DNI' }
  }

  // 2. Detección de código de barras RENIEC PDF417 clásico con delimitadores (@, |, ;, ,)
  // Muchas lectoras y códigos emiten: APELLIDO_PAT@APELLIDO_MAT@NOMBRES@...@DNI o con |
  if (limpio.includes('@') || limpio.includes('|') || limpio.includes(';') || (limpio.includes(',') && limpio.length > 20)) {
    const separador = limpio.includes('@') ? '@' : limpio.includes('|') ? '|' : limpio.includes(';') ? ';' : ','
    const partes = limpio.split(separador).map((p) => p.trim())

    // Encontrar segmento de exactamente 8 dígitos numéricos (descartando fechas tipo 19xx / 20xx)
    const dniSinFecha = partes.find(
      (p) => /^[0-9]{8}$/.test(p) && !p.startsWith('19') && !p.startsWith('20')
    )
    const cualquier8Digitos = partes.find((p) => /^[0-9]{8}$/.test(p))
    const documentoFinal = dniSinFecha || cualquier8Digitos

    // Intentar extraer nombres y apellidos si las primeras posiciones son alfabéticas
    let apellidosExtraidos: string | undefined
    let nombresExtraidos: string | undefined
    const p0 = repararAcentosYCodificacion(partes[0])
    const p1 = partes.length > 1 ? repararAcentosYCodificacion(partes[1]) : ''
    const p2 = partes.length > 2 ? repararAcentosYCodificacion(partes[2]) : ''

    if (p0.length > 1 && /^[A-ZÁÉÍÓÚÑa-záéíóúñ\s'-]+$/i.test(p0)) {
      if (p1.length > 1 && /^[A-ZÁÉÍÓÚÑa-záéíóúñ\s'-]+$/i.test(p1)) {
        apellidosExtraidos = `${p0} ${p1}`.trim()
        if (p2.length > 1 && /^[A-ZÁÉÍÓÚÑa-záéíóúñ\s'-]+$/i.test(p2)) {
          nombresExtraidos = p2.trim()
        }
      } else {
        apellidosExtraidos = p0
      }
    }

    if (documentoFinal) {
      return {
        documento: documentoFinal,
        tipo: 'DNI',
        nombres: nombresExtraidos ? repararAcentosYCodificacion(nombresExtraidos) : undefined,
        apellidos: apellidosExtraidos ? repararAcentosYCodificacion(apellidosExtraidos) : undefined,
      }
    }
  }

  // 3. Cadena exacta de 8 dígitos aislados (ej. pistola que solo emite el DNI)
  const matchExacto = limpio.match(/\b([0-9]{8})\b/)
  if (matchExacto) {
    return { documento: matchExacto[1], tipo: 'DNI' }
  }

  // 4. Cadena que contiene 8 dígitos continuos dentro de un texto
  const todos8 = Array.from(limpio.matchAll(/[0-9]{8}/g)).map((m) => m[0])
  if (todos8.length > 0) {
    // Si hay más de uno, descartar años de nacimiento que comienzan en 19 o 20
    const preferido =
      todos8.find((n) => !n.startsWith('19') && !n.startsWith('20')) || todos8[0]
    return { documento: preferido, tipo: 'DNI' }
  }

  // 5. Carné de Extranjería (CE) o Pasaporte (6 a 12 caracteres alfanuméricos)
  const matchAlfanumerico = limpio.toUpperCase().replace(/[^A-Z0-9]/g, '')
  if (matchAlfanumerico.length >= 6 && matchAlfanumerico.length <= 12) {
    const esSoloDigitos = /^[0-9]+$/.test(matchAlfanumerico)
    if (esSoloDigitos && matchAlfanumerico.length === 8) {
      return { documento: matchAlfanumerico, tipo: 'DNI' }
    }
    return { documento: matchAlfanumerico, tipo: 'CE' }
  }

  // 6. Fallback final: extraer primeros 8 dígitos disponibles
  const soloDigitos = limpio.replace(/\D/g, '')
  if (soloDigitos.length >= 8) {
    return { documento: soloDigitos.slice(0, 8), tipo: 'DNI' }
  }

  return { documento: limpio.slice(0, 12), tipo: 'DNI' }
}
