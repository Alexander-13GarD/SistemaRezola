import { useEffect, useRef, useState } from 'react'
import { BarcodeFormat, BrowserMultiFormatReader } from '@zxing/browser'
import { TipoDocumento } from '../../types/api'
import { procesarCodigoDniPeru, sonarBeepConfirmacion } from '../../utils/dni'

type EscanerDocumentoProps = {
  onCerrar: () => void
  onDetectar: (
    documento: string,
    tipo?: TipoDocumento,
    nombres?: string,
    apellidos?: string
  ) => void
}

export default function EscanerDocumento({
  onCerrar,
  onDetectar,
}: EscanerDocumentoProps) {
  const videoRef = useRef<HTMLVideoElement>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const yaProcesadoRef = useRef(false)
  const streamRef = useRef<MediaStream | null>(null)
  const controlesRef = useRef<{ stop: () => void } | null>(null)
  const nativeIntervalRef = useRef<any>(null)
  const autoFocusIntervalRef = useRef<any>(null)

  const [documentoExtraido, setDocumentoExtraido] = useState<string | null>(null)
  const [tipoSugerido, setTipoSugerido] = useState<TipoDocumento>('DNI')
  const [nombresDetectados, setNombresDetectados] = useState<string | undefined>()
  const [apellidosDetectados, setApellidosDetectados] = useState<string | undefined>()
  const [error, setError] = useState('')
  const [modoCamara, setModoCamara] = useState<'environment' | 'user'>('environment')
  const [camaraSeleccionadaId, setCamaraSeleccionadaId] = useState<string>('')
  const [feedbackEnfoque, setFeedbackEnfoque] = useState(false)
  const [enfoqueCoords, setEnfoqueCoords] = useState<{ x: number; y: number } | null>(null)

  const onDetectarRef = useRef(onDetectar)
  useEffect(() => {
    onDetectarRef.current = onDetectar
  }, [onDetectar])

  // Detener todos los flujos de cámara y escaneo
  function limpiarTodo() {
    if (autoFocusIntervalRef.current) {
      clearInterval(autoFocusIntervalRef.current)
      autoFocusIntervalRef.current = null
    }
    if (nativeIntervalRef.current) {
      clearInterval(nativeIntervalRef.current)
      nativeIntervalRef.current = null
    }
    if (controlesRef.current) {
      try {
        controlesRef.current.stop()
      } catch {}
      controlesRef.current = null
    }
    if (videoRef.current && videoRef.current.srcObject) {
      const stream = videoRef.current.srcObject as MediaStream
      stream.getTracks().forEach((track) => track.stop())
      videoRef.current.srcObject = null
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop())
      streamRef.current = null
    }
  }

  // Manejador centralizado cuando se decodifica un DNI con éxito
  function manejarCodigoDetectado(textoCrudo: string) {
    if (!textoCrudo || yaProcesadoRef.current) return
    yaProcesadoRef.current = true

    limpiarTodo()

    // Pitido y vibración de confirmación
    sonarBeepConfirmacion()

    const res = procesarCodigoDniPeru(textoCrudo)
    setDocumentoExtraido(res.documento)
    setTipoSugerido(res.tipo)
    setNombresDetectados(res.nombres)
    setApellidosDetectados(res.apellidos)

    // Notificar al formulario padre
    setTimeout(() => {
      onDetectarRef.current(res.documento, res.tipo, res.nombres, res.apellidos)
    }, 600)
  }

  // Forzar pulso de auto-enfoque continuo en el sensor
  async function dispararAutoEnfoque(track?: MediaStreamTrack) {
    const videoTrack = track || streamRef.current?.getVideoTracks()[0]
    if (!videoTrack) return

    try {
      const caps = videoTrack.getCapabilities ? (videoTrack.getCapabilities() as any) : {}
      if (caps && caps.focusMode) {
        // En Android Chrome: alternar a single-shot y luego continuous reactiva el motor de enfoque
        if (caps.focusMode.includes('single-shot')) {
          await (videoTrack as any).applyConstraints({
            advanced: [{ focusMode: 'single-shot' }],
          })
          setTimeout(async () => {
            if (caps.focusMode.includes('continuous')) {
              try {
                await (videoTrack as any).applyConstraints({
                  advanced: [{ focusMode: 'continuous' }],
                })
              } catch {}
            }
          }, 350)
        } else if (caps.focusMode.includes('continuous')) {
          await (videoTrack as any).applyConstraints({
            advanced: [{ focusMode: 'continuous' }],
          })
        }
      }
    } catch {
      // Ignorar si el hardware no permite recalibrar enfoque dinámicamente
    }
  }

  // Inicialización de la cámara con control de resolución Full HD y autoenfoque
  useEffect(() => {
    yaProcesadoRef.current = false
    setError('')
    limpiarTodo()

    // Configuración de ZXing optimizada con TRY_HARDER para DNI Azul (PDF417)
    const hints = new Map<any, any>()
    hints.set(2, [
      BarcodeFormat.PDF_417,
      BarcodeFormat.QR_CODE,
      BarcodeFormat.CODE_128,
      BarcodeFormat.CODE_39,
    ])
    hints.set(3, true) // TRY_HARDER = true (vital para micro-barras de PDF417)

    const lector = new BrowserMultiFormatReader(hints, {
      delayBetweenScanAttempts: 60,
    })

    async function iniciarCamaraYScanner() {
      try {
        // 1. Obtener la cámara con resolución nativa alta (sin forzar min que cause OverconstrainedError)
        // Solicitamos 1920x1080 o 1080x1920 y autoenfoque continuo en advanced constraints
        const isPortrait = typeof window !== 'undefined' && window.innerHeight > window.innerWidth

        const constraints: MediaStreamConstraints = {
          video: {
            deviceId: camaraSeleccionadaId ? { exact: camaraSeleccionadaId } : undefined,
            facingMode: camaraSeleccionadaId ? undefined : { ideal: modoCamara },
            width: { ideal: isPortrait ? 1080 : 1920 },
            height: { ideal: isPortrait ? 1920 : 1080 },
            advanced: [
              { focusMode: 'continuous' } as any,
              { exposureMode: 'continuous' } as any,
            ],
          },
          audio: false,
        }

        let stream: MediaStream
        try {
          stream = await navigator.mediaDevices.getUserMedia(constraints)
        } catch {
          // Fallback ultra-compatible si el dispositivo tiene restricciones estrictas
          stream = await navigator.mediaDevices.getUserMedia({
            video: {
              deviceId: camaraSeleccionadaId ? { exact: camaraSeleccionadaId } : undefined,
              facingMode: camaraSeleccionadaId ? undefined : { ideal: modoCamara },
              width: { ideal: 1280 },
              height: { ideal: 720 },
            },
            audio: false,
          })
        }

        streamRef.current = stream
        const track = stream.getVideoTracks()[0]

        // 2. Asignar al elemento de video
        if (videoRef.current) {
          videoRef.current.srcObject = stream
          try {
            await videoRef.current.play()
          } catch {}
        }

        // 3. Inspeccionar y configurar capacidades de hardware (Enfoque, Zoom, Linterna)
        if (track) {

          if (track.getCapabilities) {
            const caps = track.getCapabilities() as any
            if (caps?.focusMode && caps.focusMode.includes('continuous')) {
              try {
                await (track as any).applyConstraints({
                  advanced: [{ focusMode: 'continuous' }],
                })
              } catch {}
            }
          }
          await dispararAutoEnfoque(track)
        }

        // 4. Iniciar motor de escaneo nativo de alta velocidad (BarcodeDetector de Google en Android)
        if (typeof window !== 'undefined' && 'BarcodeDetector' in window) {
          try {
            const supported = await (window as any).BarcodeDetector.getSupportedFormats()
            const target = ['pdf417', 'qr_code', 'code_128', 'code_39'].filter((f: string) =>
              supported.includes(f)
            )

            if (target.length > 0) {
              const detectorNativo = new (window as any).BarcodeDetector({ formats: target })
              nativeIntervalRef.current = setInterval(async () => {
                if (yaProcesadoRef.current || !videoRef.current || videoRef.current.readyState < 2)
                  return
                try {
                  const barcodes = await detectorNativo.detect(videoRef.current)
                  if (barcodes && barcodes.length > 0 && !yaProcesadoRef.current) {
                    const valor = barcodes[0].rawValue
                    if (valor) {
                      manejarCodigoDetectado(valor)
                    }
                  }
                } catch {}
              }, 70)
            }
          } catch {}
        }

        // 5. Iniciar decodificador continuo ZXing con el stream Full HD recibido
        const controles = await lector.decodeFromStream(
          stream,
          videoRef.current!,
          (result) => {
            if (result && !yaProcesadoRef.current) {
              manejarCodigoDetectado(result.getText())
            }
          }
        )
        controlesRef.current = controles

        // 6. Ciclo de auto-enfoque periódico cada 3 segundos para que nunca quede desenfocado
        autoFocusIntervalRef.current = setInterval(() => {
          if (!yaProcesadoRef.current && streamRef.current) {
            dispararAutoEnfoque()
          }
        }, 3000)
      } catch (err: any) {
        console.error('Error iniciando cámara:', err)
        setError('No se pudo acceder a la cámara en vivo.')
      }
    }

    iniciarCamaraYScanner()

    return () => {
      limpiarTodo()
    }
  }, [modoCamara, camaraSeleccionadaId])

  // Tocar la pantalla para enfocar en un punto específico
  async function handleTapVideo(e: React.MouseEvent<HTMLDivElement>) {
    const rect = e.currentTarget.getBoundingClientRect()
    setEnfoqueCoords({
      x: e.clientX - rect.left,
      y: e.clientY - rect.top,
    })
    setFeedbackEnfoque(true)
    setTimeout(() => setFeedbackEnfoque(false), 850)
    // Forzar re-enfoque
    await dispararAutoEnfoque()
  }

  return (
    <div className="fixed inset-0 z-[200] flex items-center justify-center bg-slate-950/80 p-3 sm:p-5 backdrop-blur-sm">
      <div className="w-full max-w-md overflow-hidden rounded-3xl bg-white shadow-2xl border border-slate-200/80 flex flex-col">
        {/* ENCABEZADO INSTITUCIONAL */}
        <div className="flex items-center justify-between bg-[#0d1f3c] px-5 py-4 text-white">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-white/10 text-sky-300">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <path d="M4 8V5a1 1 0 011-1h3M16 4h3a1 1 0 011 1v3M20 16v3a1 1 0 01-1 1h-3M8 20H5a1 1 0 01-1-1v-3" strokeLinecap="round" />
                <path d="M7 12h10" strokeLinecap="round" />
              </svg>
            </span>
            <h2 className="text-base font-bold tracking-tight truncate">
              Escanear Documento
            </h2>
          </div>

          <div className="flex items-center gap-2">
            {!documentoExtraido && !error && (
              <button
                type="button"
                onClick={() => {
                  setCamaraSeleccionadaId('')
                  setModoCamara((prev) => (prev === 'environment' ? 'user' : 'environment'))
                }}
                title="Cambiar cámara"
                aria-label="Cambiar cámara"
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white/10 text-slate-200 hover:bg-white/20 transition active:scale-95"
              >
                <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <path d="M21 12a9 9 0 01-15.5 6.36L3 16" strokeLinecap="round" strokeLinejoin="round" />
                  <path d="M3 12a9 9 0 0115.5-6.36L21 8" strokeLinecap="round" strokeLinejoin="round" />
                  <path d="M21 3v5h-5M3 21v-5h5" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              </button>
            )}
            <button
              type="button"
              onClick={onCerrar}
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white/10 text-lg font-bold text-white hover:bg-white/20 transition active:scale-95"
              aria-label="Cerrar escáner"
            >
              ×
            </button>
          </div>
        </div>

        {/* ÁREA DEL VISOR DE LA CÁMARA */}
        {!documentoExtraido && !error && (
          <div
            onClick={handleTapVideo}
            className="relative bg-slate-950 h-[360px] sm:h-[400px] flex items-center justify-center overflow-hidden cursor-crosshair select-none"
          >
            <video
              ref={videoRef}
              autoPlay
              playsInline
              muted
              className="w-full h-full object-cover"
            />

            {/* MARCO GUÍA MINIMALISTA CON ESQUINAS */}
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center p-6">
              <div className="relative h-32 w-full max-w-[320px] rounded-2xl border border-white/30 bg-sky-400/5 shadow-[0_0_0_9999px_rgba(2,6,23,0.45)]">
                <div className="absolute inset-x-4 top-1/2 h-[2px] -translate-y-1/2 rounded-full bg-gradient-to-r from-transparent via-sky-400 to-transparent animate-pulse" />
                <span className="absolute -top-8 left-1/2 -translate-x-1/2 rounded-full bg-slate-950/80 px-3 py-1 text-[11px] font-semibold text-sky-200 backdrop-blur-xs whitespace-nowrap">
                  Alinea el código del DNI
                </span>

                <div className="absolute -top-[2px] -left-[2px] h-5 w-5 rounded-tl-xl border-t-[3px] border-l-[3px] border-sky-400" />
                <div className="absolute -top-[2px] -right-[2px] h-5 w-5 rounded-tr-xl border-t-[3px] border-r-[3px] border-sky-400" />
                <div className="absolute -bottom-[2px] -left-[2px] h-5 w-5 rounded-bl-xl border-b-[3px] border-l-[3px] border-sky-400" />
                <div className="absolute -bottom-[2px] -right-[2px] h-5 w-5 rounded-br-xl border-b-[3px] border-r-[3px] border-sky-400" />
              </div>
            </div>

            {feedbackEnfoque && (
              <div
                className="pointer-events-none absolute h-14 w-14 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-emerald-400 bg-emerald-400/15 animate-ping"
                style={{
                  left: enfoqueCoords ? `${enfoqueCoords.x}px` : '50%',
                  top: enfoqueCoords ? `${enfoqueCoords.y}px` : '50%',
                }}
              />
            )}
          </div>
        )}

        {/* ESTADO DE ÉXITO */}
        {documentoExtraido && (
          <div className="p-6 bg-white text-center space-y-3">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-emerald-100 text-emerald-700">
              <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
                <path d="M20 6L9 17l-5-5" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </div>
            <div className="rounded-2xl border border-emerald-200 bg-emerald-50/70 p-4">
              <p className="text-[11px] font-bold uppercase tracking-wider text-emerald-700">
                Documento detectado
              </p>
              <div className="mt-1.5 flex items-center justify-center gap-2">
                <span className="font-mono text-2xl sm:text-3xl font-black text-emerald-950">
                  {documentoExtraido}
                </span>
                <span className="rounded-md bg-emerald-200 px-2 py-0.5 text-xs font-bold text-emerald-900">
                  {tipoSugerido}
                </span>
              </div>
              {(nombresDetectados || apellidosDetectados) && (
                <p className="mt-1.5 text-sm font-semibold text-emerald-900">
                  {nombresDetectados} {apellidosDetectados}
                </p>
              )}
            </div>
          </div>
        )}

        {error && (
          <div className="p-6 text-center space-y-3">
            <p className="text-sm font-semibold text-red-600">{error}</p>
            <button
              type="button"
              onClick={onCerrar}
              className="rounded-xl bg-slate-900 px-5 py-2 text-xs font-bold text-white hover:bg-slate-800"
            >
              Cerrar
            </button>
          </div>
        )}
      </div>
    </div>
  )
}
