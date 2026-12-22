import { useCallback, useEffect, useRef, useState } from 'react'
import EscanerDocumento from '../components/acceso/EscanerDocumento'
import ModulosPacientesVista from '../components/ModulosPacientesVista'
import { useTiempoReal } from '../hooks/useTiempoReal'
import { accesoService } from '../services/acceso.service'
import { catalogoService } from '../services/catalogo.service'
import { personaService } from '../services/persona.service'
import {
  AforoAreaItem,
  CatalogosActivos,
  ConfigHorarioVisitas,
  HistorialItem,
  HospitalizacionItem,
  MetodoCaptura,
  Persona,
  PresenteItem,
  TipoDocumento,
  UsuarioSesion,
} from '../types/api'
import {
  finDiaPeruIso,
  formatearFechaHoraPeru,
  formatearHoraPeru,
  formatearMinutosPermanencia,
  inicioDiaPeruIso,
} from '../utils/date'
import { formatearNombrePersona, procesarCodigoDniPeru, sonarBeepConfirmacion } from '../utils/dni'

type ControlAccesoPageProps = {
  usuario?: UsuarioSesion | null
  onLogout: () => void
}

type MensajeOperacion = {
  tipo: 'entrada' | 'salida' | 'error'
  titulo: string
  descripcion: string
}

type Vista = 'inicio' | 'entrada' | 'pacientes' | 'personas' | 'historial'

function RelojEnVivo() {
  const [ahora, setAhora] = useState(new Date())
  useEffect(() => {
    const timer = setInterval(() => setAhora(new Date()), 1000)
    return () => clearInterval(timer)
  }, [])

  const horaStr = ahora.toLocaleTimeString('es-PE', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  })

  const fechaStr = ahora.toLocaleDateString('es-PE', {
    weekday: 'long',
    day: '2-digit',
    month: 'long',
    year: 'numeric',
  })

  return (
    <div className="text-right shrink-0">
      <p className="text-sm font-bold tabular-nums text-slate-800">{horaStr}</p>
      <p className="hidden text-xs capitalize text-slate-400 sm:block">{fechaStr}</p>
    </div>
  )
}

function nombreLegibleDelRol(rol?: string | null) {
  switch (rol) {
    case 'VIGILANTE':
      return 'Vigilante'
    case 'ESTADISTICA':
      return 'Estadística'
    case 'ADMINISTRADOR':
      return 'Administrador'
    default:
      return rol || 'Vigilante'
  }
}

export default function ControlAccesoPage({
  usuario,
  onLogout,
}: ControlAccesoPageProps) {
  const [vista, setVista] = useState<Vista>('inicio')
  const [catalogos, setCatalogos] = useState<CatalogosActivos | null>(null)
  const [mensajeOperacion, setMensajeOperacion] = useState<MensajeOperacion | null>(null)
  const [salidaPendiente, setSalidaPendiente] = useState<{
    id_persona: number
    nombre: string
    documento: string
    horaEntrada: string
  } | null>(null)
  const [recargarTrigger, setRecargarTrigger] = useState(0)
  const [totalDentroHeader, setTotalDentroHeader] = useState<number>(0)
  const [scannedBarcodePayload, setScannedBarcodePayload] = useState<{
    doc: string
    tipo: TipoDocumento
    nombres?: string
    apellidos?: string
    timestamp: number
  } | null>(null)

  const [usuarioMovilExpandido, setUsuarioMovilExpandido] = useState(false)
  const botonUsuarioMovilRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    if (!usuarioMovilExpandido) return

    function cerrarAlTocarFuera(event: PointerEvent) {
      const destino = event.target

      if (
        destino instanceof Node &&
        !botonUsuarioMovilRef.current?.contains(destino)
      ) {
        setUsuarioMovilExpandido(false)
      }
    }

    document.addEventListener('pointerdown', cerrarAlTocarFuera)
    return () => document.removeEventListener('pointerdown', cerrarAlTocarFuera)
  }, [usuarioMovilExpandido])
  
  const moduloAsignado = usuario?.turno_activo?.nombre_area || null

  // Auto-cierre de toasts
  useEffect(() => {
    if (!mensajeOperacion) return
    const timer = window.setTimeout(() => setMensajeOperacion(null), 4000)
    return () => window.clearTimeout(timer)
  }, [mensajeOperacion])

  // Carga inicial de catálogos (los 4 módulos de hospitalización)
  useEffect(() => {
    async function cargarCatalogos() {
      try {
        const cat = await catalogoService.obtenerCatalogos()
        setCatalogos(cat)
      } catch (err: any) {
        console.error('Error cargando catálogos:', err)
        setMensajeOperacion({
          tipo: 'error',
          titulo: 'Error de conexión',
          descripcion: err.message || 'No se pudieron cargar los catálogos del hospital.',
        })
      }
    }
    cargarCatalogos()
  }, [])

  // Mantener actualizado en tiempo real el contador de visitantes activos para el badge móvil
  const cargarConteoDentro = useCallback(async () => {
    try {
      const res = await accesoService.listarPresentes({ limite: 1, todos: true })
      setTotalDentroHeader(res.total)
    } catch {
      // Silencio si falla métrica secundaria
    }
  }, [])

  useEffect(() => {
    cargarConteoDentro()
  }, [recargarTrigger, cargarConteoDentro])

  useTiempoReal(cargarConteoDentro)

  // Listener global de pistola lectora de DNI (Hardware Barcode Scanner Wedge)
  useEffect(() => {
    let buffer = ''
    let ultimoTiempo = 0

    function handleGlobalKeyDown(e: KeyboardEvent) {
      if (['Shift', 'Control', 'Alt', 'Meta', 'CapsLock', 'Tab'].includes(e.key)) {
        return
      }

      const tiempoActual = Date.now()
      const diferencia = tiempoActual - ultimoTiempo
      ultimoTiempo = tiempoActual

      // Si el tiempo entre teclas supera 120ms, fue tipeo humano, no una pistola lectora
      if (diferencia > 120) {
        buffer = ''
      }

      if (e.key === 'Enter') {
        const codigoCapturado = buffer.trim()
        if (codigoCapturado.length >= 8) {
          const res = procesarCodigoDniPeru(codigoCapturado)
          if (res.documento) {
            e.preventDefault()
            sonarBeepConfirmacion()
            setScannedBarcodePayload({
              doc: res.documento,
              tipo: res.tipo,
              nombres: res.nombres,
              apellidos: res.apellidos,
              timestamp: Date.now(),
            })
            setVista('entrada')
            buffer = ''
            return
          }
        }
        buffer = ''
        return
      }

      if (e.key.length === 1) {
        buffer += e.key
      }
    }

    window.addEventListener('keydown', handleGlobalKeyDown)
    return () => window.removeEventListener('keydown', handleGlobalKeyDown)
  }, [])

  function cambiarVista(nuevaVista: Vista) {
    setVista(nuevaVista)
  }

  function dispararRecarga() {
    setRecargarTrigger((prev) => prev + 1)
  }

  async function handleConfirmarSalidaDirecta(id_persona: number) {
    try {
      const res = await accesoService.registrarSalida({
        id_persona,
      })
      setMensajeOperacion({
        tipo: 'salida',
        titulo: 'Salida registrada con éxito',
        descripcion: `Permanencia aproximada: ${formatearMinutosPermanencia(res.minutos_aproximados)}.`,
      })
      setSalidaPendiente(null)
      dispararRecarga()
    } catch (err: any) {
      setMensajeOperacion({
        tipo: 'error',
        titulo: 'No se pudo registrar la salida',
        descripcion: err.message || 'Error en el servidor al registrar salida.',
      })
    }
  }


  return (
    <div className="min-h-screen bg-slate-50 text-slate-800 print:bg-white">
      {/* MENÚ LATERAL - PC */}
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-64 flex-col bg-[#0d1f3c] lg:flex print:hidden">
        {/* Marca */}
        <div className="flex items-center gap-3 border-b border-white/10 px-5 py-5">
          <img
            src="/logo-sistema.png"
            alt="Logo Control de Accesos Rezola"
            className="h-12 w-12 shrink-0 object-contain drop-shadow-sm"
          />
          <div className="min-w-0">
            <h1 className="text-base font-bold text-white leading-tight truncate">
              Control de Accesos
            </h1>
            <p className="mt-0.5 text-xs text-slate-400 truncate">
              Hospital Regional Rezola
            </p>
          </div>
        </div>

        {/* Navegación */}
        <nav className="flex-1 space-y-2 p-4">
          <MenuButton
            active={vista === 'inicio'}
            onClick={() => cambiarVista('inicio')}
            icon={<HomeIcon />}
          >
            Inicio
          </MenuButton>

          <MenuButton
            active={vista === 'entrada'}
            onClick={() => cambiarVista('entrada')}
            icon={<EntryIcon />}
          >
            Registrar acceso
          </MenuButton>

          <MenuButton
            active={vista === 'pacientes'}
            onClick={() => cambiarVista('pacientes')}
            icon={<BedIcon />}
          >
            Pacientes
          </MenuButton>

          <MenuButton
            active={vista === 'personas'}
            onClick={() => cambiarVista('personas')}
            icon={<PeopleIcon />}
          >
            Visitantes
          </MenuButton>

          <MenuButton
            active={vista === 'historial'}
            onClick={() => cambiarVista('historial')}
            icon={<HistoryIcon />}
          >
            Historial
          </MenuButton>
        </nav>
      </aside>

      {/* CONTENIDO PRINCIPAL */}
      <div className="lg:pl-64 print:pl-0">
        {/* CABECERA CON INDICADOR DE MÓDULO DE HOSPITALIZACIÓN, USUARIO Y CERRAR SESIÓN */}
        <header className="sticky top-0 z-20 border-b border-slate-200 bg-white/95 backdrop-blur-md shadow-xs print:hidden">
          <div className="flex min-h-16 items-center justify-between gap-3 px-3 sm:px-6 lg:px-8">
            <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
              <img
                src="/logo-sistema.png"
                alt="Logo Control de Accesos Rezola"
                className="h-10 w-10 shrink-0 object-contain lg:hidden"
              />
              <div className="min-w-0">
                <p className="text-sm sm:text-base font-extrabold text-slate-900 truncate">
                  Hospital Regional Rezola
                </p>
                <div className="flex items-center gap-1.5 mt-0.5">
                  <div
                    className={`flex items-center gap-1.5 rounded-lg border px-2.5 py-0.5 text-xs ${
                      moduloAsignado
                        ? 'border-blue-200 bg-blue-50/90 text-blue-900'
                        : 'border-amber-200 bg-amber-50 text-amber-800'
                    }`}
                  >
                    <span
                      className={`h-2 w-2 rounded-full ${
                        moduloAsignado ? 'bg-emerald-500 animate-pulse' : 'bg-amber-500'
                      }`}
                    />
                    <span className="font-semibold text-[11px] hidden sm:inline">Módulo Asignado:</span>
                    <strong className="font-bold text-xs truncate">
                      {moduloAsignado || 'Sin turno activo'}
                    </strong>
                  </div>
                </div>
              </div>
            </div>

            {/* SECCIÓN DERECHA: RELOJ, IDENTIDAD DE USUARIO Y BOTÓN CERRAR SESIÓN */}
            <div className="flex items-center gap-2 sm:gap-4 shrink-0">
              <div className="hidden md:block">
                <RelojEnVivo />
              </div>

              {/* Tarjeta de Usuario Activo */}
              <div className="flex items-center gap-2.5 rounded-xl border border-slate-200 bg-slate-50/80 px-2.5 py-1.5 sm:px-3">
                <button
                  ref={botonUsuarioMovilRef}
                  type="button"
                  onClick={() => setUsuarioMovilExpandido((expandido) => !expandido)}
                  className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-blue-700 text-xs font-bold text-white shadow-xs sm:hidden"
                  aria-label={
                    usuarioMovilExpandido
                      ? 'Ocultar nombre y rol del usuario'
                      : 'Mostrar nombre y rol del usuario'
                  }
                  aria-expanded={usuarioMovilExpandido}
                >
                  {usuario?.nombres ? usuario.nombres.charAt(0).toUpperCase() : 'V'}
                </button>

                <div className="hidden h-8 w-8 shrink-0 items-center justify-center rounded-full bg-blue-700 text-xs font-bold text-white shadow-xs sm:flex">
                  {usuario?.nombres ? usuario.nombres.charAt(0).toUpperCase() : 'V'}
                </div>

                <div
                  className={`${usuarioMovilExpandido ? 'block' : 'hidden'} min-w-0 max-w-[42vw] text-left sm:block sm:max-w-none`}
                >
                  <p className="break-words text-xs font-bold text-slate-900 sm:max-w-[120px] sm:truncate lg:max-w-[160px]">
                    {usuario ? `${usuario.nombres} ${usuario.apellidos}` : 'Vigilante de Turno'}
                  </p>
                  <span className="inline-block rounded bg-blue-100 px-1.5 py-0.2 text-[10px] font-bold uppercase tracking-wide text-blue-800">
                    {nombreLegibleDelRol(usuario?.rol)}
                  </span>
                </div>
              </div>

              {/* Botón Cerrar Sesión Visible en Cabecera */}
              <button
                type="button"
                onClick={onLogout}
                className="flex items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-bold text-rose-700 hover:bg-rose-100 hover:border-rose-300 transition-all duration-150 shadow-xs active:scale-95"
                title="Cerrar sesión del sistema"
              >
                <svg className="h-4 w-4 text-rose-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M17 16l4-4m0 0l-4-4m4 4H7m6 4v1a3 3 0 01-3 3H6a3 3 0 01-3-3V7a3 3 0 013-3h4a3 3 0 013 3v1" />
                </svg>
                <span className="hidden sm:inline">Cerrar sesión</span>
              </button>
            </div>
          </div>
        </header>

        {/* CUERPO SEGÚN VISTA (CON PADDING INFERIOR PARA BARRA MÓVIL) */}
        <main className="p-3 sm:p-6 lg:p-8 pb-24 lg:pb-8 print:p-0">
          {vista === 'inicio' && <InicioVista />}

          {vista === 'entrada' && (
            <RegistrarAccesoVista
              usuario={usuario}
              scannedBarcodePayload={scannedBarcodePayload}
              onLimpiarBarcodePayload={() => setScannedBarcodePayload(null)}
              onOperacionExitosa={(mensaje) => {
                setMensajeOperacion(mensaje)
                dispararRecarga()
              }}
            />
          )}

          {vista === 'pacientes' && <ModulosPacientesVista />}

          {vista === 'personas' && (
            <PersonasDentroVista
              usuario={usuario}
              catalogos={catalogos}
              onSolicitarSalida={(item) =>
                setSalidaPendiente({
                  id_persona: item.id_persona,
                  nombre: `${item.nombres} ${item.apellidos}`,
                  documento: `${item.tipo_documento} ${item.numero_documento}`,
                  horaEntrada: item.entrada_utc,
                })
              }
            />
          )}

          {vista === 'historial' && (
            <HistorialVista key={recargarTrigger} catalogos={catalogos} />
          )}
        </main>

        {vista !== 'entrada' && (
          <button
            type="button"
            onClick={() => cambiarVista('entrada')}
            aria-label="Registrar acceso"
            title="Registrar acceso"
            className="fixed bottom-20 right-2 z-40 flex h-13 w-13 items-center justify-center rounded-full bg-blue-700 text-white shadow-xl transition hover:bg-blue-800 active:scale-95 lg:hidden print:hidden"
          >
            <svg
              aria-hidden="true"
              className="h-7 w-7"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="3"
              strokeLinecap="round"
            >
              <path d="M12 5v14M5 12h14" />
            </svg>
          </button>
        )}



        {/* BARRA DE NAVEGACIÓN INFERIOR MÓVIL (NATIVE-FEEL EN CELULAR) */}
        <nav className="fixed bottom-0 inset-x-0 z-30 flex items-center justify-around border-t border-slate-200 bg-white/95 py-1.5 px-2 backdrop-blur lg:hidden shadow-lg print:hidden">
          <button
            type="button"
            onClick={() => cambiarVista('inicio')}
            className={`flex flex-col items-center justify-center flex-1 py-1 px-1 rounded-xl transition ${
              vista === 'inicio' ? 'text-blue-700 font-bold' : 'text-slate-500 font-medium hover:text-slate-900'
            }`}
          >
            <div className={`p-1 rounded-lg ${vista === 'inicio' ? 'bg-blue-100 text-blue-700' : ''}`}>
              <HomeIcon />
            </div>
            <span className="text-[11px] mt-0.5">Inicio</span>
          </button>

          <button
            type="button"
            onClick={() => cambiarVista('pacientes')}
            className={`flex flex-col items-center justify-center flex-1 py-1 px-1 rounded-xl transition ${
              vista === 'pacientes' ? 'text-blue-700 font-bold' : 'text-slate-500 font-medium hover:text-slate-900'
            }`}
          >
            <div className={`p-1 rounded-lg ${vista === 'pacientes' ? 'bg-blue-100 text-blue-700' : ''}`}>
              <BedIcon />
            </div>
            <span className="text-[11px] mt-0.5">Pacientes</span>
          </button>

          <button
            type="button"
            onClick={() => cambiarVista('personas')}
            className={`relative flex flex-col items-center justify-center flex-1 py-1 px-1 rounded-xl transition ${
              vista === 'personas' ? 'text-blue-700 font-bold' : 'text-slate-500 font-medium hover:text-slate-900'
            }`}
          >
            <div className={`relative p-1 rounded-lg ${vista === 'personas' ? 'bg-blue-100 text-blue-700' : ''}`}>
              <PeopleIcon />
              {totalDentroHeader > 0 && (
                <span className="absolute -top-1 -right-2 flex h-4 min-w-4 items-center justify-center rounded-full bg-blue-700 px-1 text-[9px] font-extrabold text-white">
                  {totalDentroHeader > 99 ? '99+' : totalDentroHeader}
                </span>
              )}
            </div>
            <span className="text-[11px] mt-0.5">Visitantes</span>
          </button>

          <button
            type="button"
            onClick={() => cambiarVista('historial')}
            className={`flex flex-col items-center justify-center flex-1 py-1 px-1 rounded-xl transition ${
              vista === 'historial' ? 'text-blue-700 font-bold' : 'text-slate-500 font-medium hover:text-slate-900'
            }`}
          >
            <div className={`p-1 rounded-lg ${vista === 'historial' ? 'bg-blue-100 text-blue-700' : ''}`}>
              <HistoryIcon />
            </div>
            <span className="text-[11px] mt-0.5">Historial</span>
          </button>
        </nav>

        {/* TOAST DE MENSAJE DE OPERACIÓN */}
        {mensajeOperacion && (
          <div className="fixed bottom-20 left-4 right-4 z-[110] sm:bottom-5 sm:left-auto sm:right-6 sm:w-[400px]">
            <div
              className={`rounded-xl border bg-white p-4 shadow-xl ${
                mensajeOperacion.tipo === 'entrada'
                  ? 'border-emerald-200'
                  : mensajeOperacion.tipo === 'salida'
                  ? 'border-blue-200'
                  : 'border-red-200'
              }`}
            >
              <div className="flex items-start gap-3">
                <div
                  className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full ${
                    mensajeOperacion.tipo === 'entrada'
                      ? 'bg-emerald-100 text-emerald-700'
                      : mensajeOperacion.tipo === 'salida'
                      ? 'bg-blue-100 text-blue-700'
                      : 'bg-red-100 text-red-700'
                  }`}
                >
                  {mensajeOperacion.tipo === 'error' ? '!' : <CheckIcon />}
                </div>

                <div className="min-w-0 flex-1">
                  <p className="font-bold text-slate-900">{mensajeOperacion.titulo}</p>
                  <p className="mt-1 text-sm text-slate-600">{mensajeOperacion.descripcion}</p>
                </div>

                <button
                  type="button"
                  onClick={() => setMensajeOperacion(null)}
                  className="text-xl text-slate-400 hover:text-slate-700"
                >
                  ×
                </button>
              </div>
            </div>
          </div>
        )}

        {/* MODAL DE CONFIRMACIÓN DE SALIDA */}
        {salidaPendiente && (
          <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/50 p-4">
            <div className="w-full max-w-md overflow-hidden rounded-2xl bg-white shadow-2xl">
              <div className="p-6">
                <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-red-100 text-red-600">
                  <ExitIcon />
                </div>

                <div className="mt-5 text-center">
                  <h3 className="text-xl font-bold text-slate-900">¿Registrar salida?</h3>
                  <p className="mt-2 text-sm text-slate-500">
                    Confirma que la persona finaliza su visita en el módulo:
                    <br />
                    <strong className="text-slate-800">{moduloAsignado || 'Hospitalización'}</strong>
                  </p>
                </div>

                <div className="mt-6 rounded-xl border border-slate-200 bg-slate-50 p-4">
                  <p className="font-bold text-slate-900">{salidaPendiente.nombre}</p>
                  <p className="mt-1 text-sm text-slate-500">{salidaPendiente.documento}</p>
                  <div className="mt-4 border-t border-slate-200 pt-3 text-xs text-slate-600">
                    Ingresó:{' '}
                    <strong>{formatearFechaHoraPeru(salidaPendiente.horaEntrada)}</strong>
                  </div>
                </div>

                <div className="mt-6 flex flex-col-reverse gap-3 sm:flex-row">
                  <button
                    type="button"
                    onClick={() => setSalidaPendiente(null)}
                    className="flex-1 rounded-lg border border-slate-300 bg-white px-4 py-3 font-semibold text-slate-700 transition hover:bg-slate-50"
                  >
                    Cancelar
                  </button>

                  <button
                    type="button"
                    onClick={() => handleConfirmarSalidaDirecta(salidaPendiente.id_persona)}
                    className="flex-1 rounded-lg bg-red-600 px-4 py-3 font-semibold text-white transition hover:bg-red-700"
                  >
                    Sí, registrar salida
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}

/* =========================================================================
   1. VISTA DE INICIO (DASHBOARD INFORMATIVO EN TIEMPO REAL - SOLO LECTURA)
========================================================================= */
function InicioVista() {
  const [aforos, setAforos] = useState<AforoAreaItem[]>([])
  const [totalPacientes, setTotalPacientes] = useState<number>(0)
  const [totalVisitantes, setTotalVisitantes] = useState<number>(0)
  const [cargando, setCargando] = useState(true)

  const cargarDatos = useCallback(async (silencioso = false) => {
    if (!silencioso) setCargando(true)
    try {
      const aforoData = await accesoService.consultarAforo()
      const lista = aforoData || []
      setAforos(lista)
      setTotalPacientes(
        lista.reduce((acc, item) => acc + (item.pacientes_internados || 0), 0)
      )
      setTotalVisitantes(
        lista.reduce((acc, item) => acc + (item.visitantes_dentro || 0), 0)
      )
    } catch (err) {
      console.error('Error cargando métricas en Inicio:', err)
    } finally {
      if (!silencioso) setCargando(false)
    }
  }, [])

  useEffect(() => {
    cargarDatos(false)
  }, [cargarDatos])

  useTiempoReal(() => cargarDatos(true))

  return (
    <div className="space-y-4">
      {/* TARJETAS RESUMEN CONSOLIDADAS (NO INTERACTIVAS) */}
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 shadow-sm">
          <p className="text-xs font-bold uppercase tracking-wider text-slate-400">
            Pacientes Internados
          </p>
          <div className="mt-3 flex items-baseline gap-3">
            <span className="text-4xl font-extrabold text-blue-900">
              {cargando ? '…' : totalPacientes}
            </span>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-bold text-emerald-700">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 animate-pulse" />
              En tiempo real
            </span>
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 shadow-sm">
          <p className="text-xs font-bold uppercase tracking-wider text-slate-400">
            Visitantes Activos
          </p>
          <div className="mt-3 flex items-baseline gap-3">
            <span className="text-4xl font-extrabold text-slate-900">
              {cargando ? '…' : totalVisitantes}
            </span>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-bold text-emerald-700">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 animate-pulse" />
              En tiempo real
            </span>
          </div>
        </div>
      </div>

      {/* RESUMEN VISUAL POR MÓDULO / ÁREA (SOLO LECTURA) */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="border-b border-slate-100 pb-3.5">
          <h3 className="font-bold text-slate-900">Resumen por Módulo</h3>
        </div>

        <div className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {aforos.map((item) => (
            <div
              key={item.id_area}
              className={`rounded-xl border p-4 ${
                item.estado_aforo === 'COMPLETO'
                  ? 'border-red-200 bg-red-50/40'
                  : item.estado_aforo === 'ALERTA'
                  ? 'border-amber-200 bg-amber-50/40'
                  : 'border-slate-200 bg-slate-50/60'
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <p className="font-bold text-slate-900">{item.area}</p>
                <span
                  className={`rounded-full px-2 py-0.5 text-[10px] font-extrabold uppercase ${
                    item.estado_aforo === 'COMPLETO'
                      ? 'bg-red-200 text-red-800'
                      : item.estado_aforo === 'ALERTA'
                      ? 'bg-amber-200 text-amber-800'
                      : 'bg-emerald-100 text-emerald-800'
                  }`}
                >
                  {item.estado_aforo}
                </span>
              </div>

              <div className="mt-3.5 grid grid-cols-2 gap-2">
                <div className="rounded-lg bg-white border border-slate-200/80 p-2.5">
                  <p className="text-[10px] font-bold uppercase tracking-wide text-slate-400">
                    Pacientes
                  </p>
                  <p className="mt-1 text-xl font-extrabold text-blue-900">
                    {item.pacientes_internados ?? 0}
                  </p>
                </div>
                <div className="rounded-lg bg-white border border-slate-200/80 p-2.5">
                  <p className="text-[10px] font-bold uppercase tracking-wide text-slate-400">
                    Visitantes
                  </p>
                  <p className="mt-1 text-xl font-extrabold text-slate-900">
                    {item.visitantes_dentro}
                  </p>
                </div>
              </div>

              {item.limite_visitantes && (
                <div className="mt-3">
                  <div className="mb-1 flex items-center justify-between text-[11px] text-slate-500">
                    <span>Aforo visitantes</span>
                    <span className="font-semibold text-slate-700">
                      {item.visitantes_dentro} / {item.limite_visitantes}
                    </span>
                  </div>
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-200">
                    <div
                      className={`h-full rounded-full transition-all duration-500 ${
                        item.estado_aforo === 'COMPLETO'
                          ? 'bg-red-600'
                          : item.estado_aforo === 'ALERTA'
                          ? 'bg-amber-500'
                          : 'bg-emerald-500'
                      }`}
                      style={{
                        width: `${Math.min(100, item.porcentaje_ocupacion || 0)}%`,
                      }}
                    />
                  </div>
                </div>
              )}
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}

/* =========================================================================
   2. VISTA REGISTRAR ACCESO (VISITAS A HOSPITALIZACIÓN POR MÓDULO)
========================================================================= */
function RegistrarAccesoVista({
  usuario,
  scannedBarcodePayload,
  onLimpiarBarcodePayload,
  onOperacionExitosa,
}: {
  usuario?: UsuarioSesion | null
  scannedBarcodePayload?: {
    doc: string
    tipo: TipoDocumento
    nombres?: string
    apellidos?: string
    timestamp: number
  } | null
  onLimpiarBarcodePayload?: () => void
  onOperacionExitosa: (mensaje: MensajeOperacion) => void
}) {
  const [tipoDocumento, setTipoDocumento] = useState<TipoDocumento>('DNI')
  const [numeroDocumento, setNumeroDocumento] = useState('')
  const [buscando, setBuscando] = useState(false)
  const [camaraAbierta, setCamaraAbierta] = useState(false)
  const [metodoCaptura, setMetodoCaptura] = useState<MetodoCaptura>('MANUAL')

  const moduloTurno = usuario?.turno_activo?.nombre_area || null

  // Estados del flujo
  const [personaEncontrada, setPersonaEncontrada] = useState<Persona | null>(null)
  const [tieneAccesoAbierto, setTieneAccesoAbierto] = useState(false)

  // Edición de persona existente
  const [modoEditarPersona, setModoEditarPersona] = useState(false)
  const [editNombres, setEditNombres] = useState('')
  const [editApellidos, setEditApellidos] = useState('')
  const [actualizandoPersona, setActualizandoPersona] = useState(false)

  // Formulario de nueva persona (si no existe en el padrón local)
  const [modoCrearPersona, setModoCrearPersona] = useState(false)
  const [nuevoNombres, setNuevoNombres] = useState('')
  const [nuevoApellidos, setNuevoApellidos] = useState('')
  const [guardandoPersona, setGuardandoPersona] = useState(false)

  // Pacientes sugeridos por vínculo familiar (RF B25) y búsqueda por campo en el módulo (RF B26)
  const [pacientesSugeridos, setPacientesSugeridos] = useState<HospitalizacionItem[]>([])
  const [hospitalizaciones, setHospitalizaciones] = useState<HospitalizacionItem[]>([])
  const [pacienteSeleccionado, setPacienteSeleccionado] = useState<HospitalizacionItem | null>(null)
  const [busquedaPacNombres, setBusquedaPacNombres] = useState('')
  const [busquedaPacApellidos, setBusquedaPacApellidos] = useState('')
  const [busquedaPacDni, setBusquedaPacDni] = useState('')
  const [busquedaPacHistoria, setBusquedaPacHistoria] = useState('')
  const [cargandoHosp, setCargandoHosp] = useState(false)
  const [procesandoAcceso, setProcesandoAcceso] = useState(false)
  const [errorLocal, setErrorLocal] = useState('')

  const documentoInputRef = useRef<HTMLInputElement>(null)

  // Foco automático en el input de documento al cargar la vista
  useEffect(() => {
    const t = setTimeout(() => {
      documentoInputRef.current?.focus()
    }, 150)
    return () => clearTimeout(t)
  }, [])

  // Si llega un escaneo por hardware (pistola lectora USB / Bluetooth -> LECTORA)
  useEffect(() => {
    if (scannedBarcodePayload && scannedBarcodePayload.timestamp > 0) {
      setMetodoCaptura('LECTORA')
      setNumeroDocumento(scannedBarcodePayload.doc)
      setTipoDocumento(scannedBarcodePayload.tipo)
      if (scannedBarcodePayload.nombres) setNuevoNombres(scannedBarcodePayload.nombres)
      if (scannedBarcodePayload.apellidos) setNuevoApellidos(scannedBarcodePayload.apellidos)
      handleBuscarPersona(
        scannedBarcodePayload.doc,
        scannedBarcodePayload.tipo,
        scannedBarcodePayload.nombres,
        scannedBarcodePayload.apellidos
      )
      onLimpiarBarcodePayload?.()
    }
  }, [scannedBarcodePayload])

  // Cuando se identifica a un visitante sin acceso abierto, cargar sugerencias familiares (RF B25)
  // y los pacientes internados en el módulo asignado al vigilante (RF B26)
  useEffect(() => {
    if (personaEncontrada && !tieneAccesoAbierto) {
      setCargandoHosp(true)
      Promise.all([
        catalogoService.sugerirPacientesPorVinculo(personaEncontrada.id_persona).catch(() => []),
        catalogoService.obtenerHospitalizaciones().catch(() => []),
      ])
        .then(([sugeridos, todosModulo]) => {
          setPacientesSugeridos(sugeridos)
          setHospitalizaciones(todosModulo)
        })
        .finally(() => setCargandoHosp(false))
    } else {
      setPacientesSugeridos([])
      setHospitalizaciones([])
      setPacienteSeleccionado(null)
      setBusquedaPacNombres('')
      setBusquedaPacApellidos('')
      setBusquedaPacDni('')
      setBusquedaPacHistoria('')
    }
  }, [personaEncontrada, tieneAccesoAbierto])

  function limpiarEstadoBusqueda() {
    setPersonaEncontrada(null)
    setTieneAccesoAbierto(false)
    setModoCrearPersona(false)
    setModoEditarPersona(false)
    setNuevoNombres('')
    setNuevoApellidos('')
    setPacientesSugeridos([])
    setHospitalizaciones([])
    setPacienteSeleccionado(null)
    setBusquedaPacNombres('')
    setBusquedaPacApellidos('')
    setBusquedaPacDni('')
    setBusquedaPacHistoria('')
    setErrorLocal('')
  }

  function handleDocumentoChange(val: string) {
    const limpio =
      tipoDocumento === 'DNI'
        ? val.replace(/\D/g, '').slice(0, 8)
        : val.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 12)
    setNumeroDocumento(limpio)
    setMetodoCaptura('MANUAL')
    if (personaEncontrada || modoCrearPersona) {
      limpiarEstadoBusqueda()
    }
  }

  async function handleBuscarPersona(
    docParam?: string,
    tipoParam?: TipoDocumento,
    nombresOpt?: string,
    apellidosOpt?: string
  ) {
    const doc = (docParam !== undefined ? docParam : numeroDocumento).trim()
    const tipo = tipoParam || tipoDocumento

    if (!doc || buscando) return
    if (tipo === 'DNI' && doc.length !== 8) {
      setErrorLocal('El DNI debe contener exactamente 8 dígitos numéricos.')
      return
    }

    setBuscando(true)
    setErrorLocal('')
    limpiarEstadoBusqueda()

    try {
      const res = await personaService.buscarPorDocumento(tipo, doc)
      if (res.encontrado && res.data) {
        setPersonaEncontrada(res.data)
        setTieneAccesoAbierto(!!res.tieneAccesoAbierto)
      } else {
        setModoCrearPersona(true)
        if (nombresOpt) setNuevoNombres(nombresOpt)
        if (apellidosOpt) setNuevoApellidos(apellidosOpt)
      }
    } catch (err: any) {
      setErrorLocal(err.message || 'Error al buscar el documento.')
    } finally {
      setBuscando(false)
    }
  }

  async function handleGuardarNuevaPersona(e: React.FormEvent) {
    e.preventDefault()
    if (!nuevoNombres.trim() || !nuevoApellidos.trim()) {
      setErrorLocal('Por favor, ingrese nombres y apellidos completos.')
      return
    }

    setGuardandoPersona(true)
    setErrorLocal('')

    try {
      const nueva = await personaService.crearPersona({
        tipo_documento: tipoDocumento,
        numero_documento: numeroDocumento,
        nombres: nuevoNombres.trim(),
        apellidos: nuevoApellidos.trim(),
      })
      setPersonaEncontrada(nueva)
      setModoCrearPersona(false)
      setTieneAccesoAbierto(false)
    } catch (err: any) {
      setErrorLocal(err.message || 'No se pudo registrar a la persona.')
    } finally {
      setGuardandoPersona(false)
    }
  }

  async function handleActualizarPersona(e: React.FormEvent) {
    e.preventDefault()
    if (!personaEncontrada || !editNombres.trim() || !editApellidos.trim()) return
    setActualizandoPersona(true)
    setErrorLocal('')
    try {
      const actualizada = await personaService.actualizarPersona(personaEncontrada.id_persona, {
        nombres: editNombres.trim(),
        apellidos: editApellidos.trim(),
      })
      setPersonaEncontrada(actualizada)
      setModoEditarPersona(false)
    } catch (err: any) {
      setErrorLocal(err.message || 'No se pudo actualizar los nombres de la persona.')
    } finally {
      setActualizandoPersona(false)
    }
  }

  async function handleBuscarPacienteManualServidor() {
    const q = `${busquedaPacNombres} ${busquedaPacApellidos}`.trim()
    if (!q) {
      setCargandoHosp(true)
      catalogoService
        .obtenerHospitalizaciones()
        .then((items) => setHospitalizaciones(items))
        .finally(() => setCargandoHosp(false))
      return
    }
    setCargandoHosp(true)
    try {
      const encontrados = await catalogoService.buscarPacientesPorNombre(q)
      setHospitalizaciones(encontrados)
    } catch (err: any) {
      setErrorLocal(err.message || 'Error al buscar pacientes en el módulo.')
    } finally {
      setCargandoHosp(false)
    }
  }

  async function handleRegistrarEntradaSubmit() {
    if (!personaEncontrada) return
    if (!pacienteSeleccionado) {
      setErrorLocal('Debe seleccionar y confirmar al paciente hospitalizado que recibirá la visita.')
      return
    }

    setProcesandoAcceso(true)
    setErrorLocal('')

    try {
      await accesoService.registrarEntrada({
        id_persona: Number(personaEncontrada.id_persona),
        id_area: Number(pacienteSeleccionado.id_area),
        metodo: metodoCaptura,
        id_hospitalizacion: Number(pacienteSeleccionado.id_hospitalizacion),
      })

      onOperacionExitosa({
        tipo: 'entrada',
        titulo: 'Visita registrada en base de datos',
        descripcion: `${formatearNombrePersona(personaEncontrada.nombres, personaEncontrada.apellidos)} ingresó al Módulo ${pacienteSeleccionado.area_nombre} (Visita a ${formatearNombrePersona(pacienteSeleccionado.paciente_nombres, pacienteSeleccionado.paciente_apellidos)}).`,
      })

      setNumeroDocumento('')
      setMetodoCaptura('MANUAL')
      limpiarEstadoBusqueda()
      documentoInputRef.current?.focus()
    } catch (err: any) {
      const msg = err.message || 'Error al registrar la entrada.'
      setErrorLocal(msg)
      onOperacionExitosa({
        tipo: 'error',
        titulo: 'No se pudo registrar la entrada',
        descripcion: msg,
      })
    } finally {
      setProcesandoAcceso(false)
    }
  }

  async function handleRegistrarSalidaSubmit() {
    if (!personaEncontrada) return

    setProcesandoAcceso(true)
    setErrorLocal('')

    try {
      const res = await accesoService.registrarSalida({
        id_persona: Number(personaEncontrada.id_persona),
      })

      onOperacionExitosa({
        tipo: 'salida',
        titulo: 'Salida registrada en base de datos',
        descripcion: `${formatearNombrePersona(personaEncontrada.nombres, personaEncontrada.apellidos)} finalizó su visita en ${moduloTurno ? `Módulo ${moduloTurno}` : 'Hospitalización'}. Permanencia: ${formatearMinutosPermanencia(res.minutos_aproximados)}.`,
      })

      setNumeroDocumento('')
      setMetodoCaptura('MANUAL')
      limpiarEstadoBusqueda()
      documentoInputRef.current?.focus()
    } catch (err: any) {
      const msg = err.message || 'Error al registrar la salida.'
      setErrorLocal(msg)
      onOperacionExitosa({
        tipo: 'error',
        titulo: 'No se pudo registrar la salida',
        descripcion: msg,
      })
    } finally {
      setProcesandoAcceso(false)
    }
  }

  const hayFiltroPaciente = Boolean(
    busquedaPacNombres.trim() ||
      busquedaPacApellidos.trim() ||
      busquedaPacDni.trim() ||
      busquedaPacHistoria.trim()
  )

  const pacientesFiltrados = hospitalizaciones.filter((h) => {
    const qNom = busquedaPacNombres.trim().toLowerCase()
    const qApe = busquedaPacApellidos.trim().toLowerCase()
    const qDni = busquedaPacDni.trim().toLowerCase()
    const qHc = busquedaPacHistoria.trim().toLowerCase()

    if (qNom && !h.paciente_nombres.toLowerCase().includes(qNom)) return false
    if (qApe && !h.paciente_apellidos.toLowerCase().includes(qApe)) return false
    if (qDni && !h.paciente_doc.toLowerCase().includes(qDni)) return false
    if (qHc && !h.numero_historia.toLowerCase().includes(qHc)) return false
    return true
  })

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      {camaraAbierta && (
        <EscanerDocumento
          onCerrar={() => setCamaraAbierta(false)}
          onDetectar={(doc, tipo, nombres, apellidos) => {
            setMetodoCaptura('CAMARA')
            setNumeroDocumento(doc)
            if (tipo) setTipoDocumento(tipo)
            if (nombres) setNuevoNombres(nombres)
            if (apellidos) setNuevoApellidos(apellidos)
            setCamaraAbierta(false)
            handleBuscarPersona(doc, tipo || tipoDocumento, nombres, apellidos)
          }}
        />
      )}

      {/* ENCABEZADO DE VISTA */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-2xl font-bold text-slate-900">Registrar Acceso</h2>
        <span className="rounded-full bg-blue-50 border border-blue-200 px-3 py-1 text-xs font-bold text-blue-800">
          Módulo: {moduloTurno || 'Sin turno'}
        </span>
      </div>

      {/* BLOQUE DE IDENTIFICACIÓN */}
      <div className="rounded-2xl border border-slate-200/90 bg-white p-4 sm:p-6 shadow-sm space-y-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-[175px_1fr_auto] sm:items-end">
          <div>
            <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500">
              Tipo documento
            </label>
            <select
              value={tipoDocumento}
              onChange={(e) => {
                setTipoDocumento(e.target.value as TipoDocumento)
                limpiarEstadoBusqueda()
              }}
              className="mt-1.5 h-12 w-full rounded-xl border border-slate-300 bg-slate-50 px-3.5 text-sm font-semibold text-slate-800 outline-none transition focus:border-blue-600 focus:bg-white focus:ring-2 focus:ring-blue-100"
            >
              <option value="DNI">DNI (Perú)</option>
              <option value="CE">Carné Extranjería</option>
              <option value="PAS">Pasaporte</option>
            </select>
          </div>

          <div>
            <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500">
              Número de documento
            </label>
            <input
              ref={documentoInputRef}
              type="text"
              inputMode={tipoDocumento === 'DNI' ? 'numeric' : 'text'}
              autoComplete="off"
              placeholder={tipoDocumento === 'DNI' ? 'Ej. 74237354' : 'Ingrese el número'}
              value={numeroDocumento}
              onChange={(e) => handleDocumentoChange(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault()
                  const val = (e.target as HTMLInputElement).value
                  const parsed = procesarCodigoDniPeru(val)
                  if (parsed.documento) {
                    setNumeroDocumento(parsed.documento)
                    setTipoDocumento(parsed.tipo)
                    handleBuscarPersona(parsed.documento, parsed.tipo, parsed.nombres, parsed.apellidos)
                  } else {
                    handleBuscarPersona(val)
                  }
                }
              }}
              className="mt-1.5 h-12 w-full rounded-xl border border-slate-300 bg-slate-50 px-4 text-base font-bold tracking-wider text-slate-900 placeholder:font-normal placeholder:tracking-normal placeholder:text-slate-400 outline-none transition focus:border-blue-600 focus:bg-white focus:ring-2 focus:ring-blue-100"
            />
          </div>

          <div className="grid grid-cols-2 gap-2.5 sm:flex sm:items-center">
            <button
              type="button"
              onClick={() => setCamaraAbierta(true)}
              title="Escanear documento con cámara"
              aria-label="Abrir cámara para escanear documento"
              className="inline-flex h-12 items-center justify-center gap-2 rounded-xl border border-blue-200 bg-blue-50/90 px-4 text-sm font-bold text-blue-700 transition hover:border-blue-300 hover:bg-blue-100 active:scale-[0.98]"
            >
              <ScanIcon />
              <span>Cámara</span>
            </button>

            <button
              type="button"
              onClick={() => handleBuscarPersona()}
              disabled={!numeroDocumento.trim() || buscando}
              className="inline-flex h-12 items-center justify-center rounded-xl bg-blue-700 px-6 text-sm font-bold text-white shadow-xs transition hover:bg-blue-800 active:scale-[0.98] disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-400 disabled:shadow-none"
            >
              {buscando ? 'Consultando…' : 'Identificar'}
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3 text-[11px] text-slate-400">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 px-2.5 py-0.5 font-medium text-slate-600">
            <span className="h-1.5 w-1.5 rounded-full bg-blue-500" />
            Escáner por cámara
          </span>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 px-2.5 py-0.5 font-medium text-slate-600">
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
            Lectora de DNI activa
          </span>
        </div>

        {errorLocal && (
          <div className="rounded-xl border border-red-200 bg-red-50 p-3.5 text-sm text-red-700">
            {errorLocal}
          </div>
        )}
      </div>

      {/* CASO A: PERSONA NO REGISTRADA (404) -> REGISTRO DE IDENTIDAD */}
      {modoCrearPersona && (
        <form
          onSubmit={handleGuardarNuevaPersona}
          className="rounded-2xl border border-amber-300 bg-amber-50/60 p-6 shadow-sm"
        >
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-full bg-amber-200 text-amber-800 font-bold text-lg">
              ?
            </div>
            <div>
              <h3 className="font-bold text-amber-950">Persona no registrada en el sistema</h3>
              <p className="text-xs text-amber-800">
                Solicite el documento en físico, confirme los nombres y apellidos y guárdelos para continuar.
              </p>
            </div>
          </div>

          <div className="mt-5 grid gap-4 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-bold uppercase tracking-wider text-slate-700">
                Nombres
              </label>
              <input
                type="text"
                required
                value={nuevoNombres}
                onChange={(e) => setNuevoNombres(e.target.value)}
                placeholder="Ej. Carlos Alberto"
                className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm outline-none focus:border-blue-600"
              />
            </div>
            <div>
              <label className="block text-xs font-bold uppercase tracking-wider text-slate-700">
                Apellidos
              </label>
              <input
                type="text"
                required
                value={nuevoApellidos}
                onChange={(e) => setNuevoApellidos(e.target.value)}
                placeholder="Ej. Ramírez Soto"
                className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm outline-none focus:border-blue-600"
              />
            </div>
          </div>

          <div className="mt-5 flex justify-end gap-3">
            <button
              type="button"
              onClick={limpiarEstadoBusqueda}
              className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-600 hover:bg-slate-50"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={guardandoPersona}
              className="rounded-lg bg-blue-700 px-6 py-2 text-sm font-bold text-white transition hover:bg-blue-800 disabled:bg-slate-300"
            >
              {guardandoPersona ? 'Registrando…' : 'Registrar persona e iniciar acceso'}
            </button>
          </div>
        </form>
      )}

      {/* CASO B: PERSONA ENCONTRADA CON ACCESO ABIERTO -> REGISTRAR SALIDA */}
      {personaEncontrada && tieneAccesoAbierto && (
        <div className="rounded-2xl border border-amber-300 bg-white p-6 shadow-sm">
          <div className="flex items-center justify-between border-b border-amber-100 pb-4">
            <div className="flex items-center gap-3">
              <div>
                <h3 className="font-bold text-slate-900">Persona actualmente con visita abierta</h3>
                <p className="text-xs text-amber-800">
                  El servidor detectó una visita abierta sin salida previa. Corresponde registrar su salida del módulo.
                </p>
              </div>
            </div>
            <span className="rounded-full bg-amber-100 px-3 py-1 text-xs font-bold text-amber-800">
              DENTRO
            </span>
          </div>

          <div className="mt-5 rounded-xl border border-slate-100 bg-slate-50 p-4">
            <p className="text-lg font-bold text-slate-900">
              {formatearNombrePersona(personaEncontrada.nombres, personaEncontrada.apellidos)}
            </p>
            <p className="text-xs text-slate-500">
              {personaEncontrada.tipo_documento} {personaEncontrada.numero_documento}
            </p>
          </div>

          <div className="mt-6 flex flex-col-reverse justify-end gap-3 sm:flex-row">
            <button
              type="button"
              onClick={limpiarEstadoBusqueda}
              className="rounded-lg border border-slate-300 bg-white px-5 py-3 text-sm font-semibold text-slate-600 hover:bg-slate-50"
            >
              Otro documento
            </button>
            <button
              type="button"
              disabled={procesandoAcceso}
              onClick={handleRegistrarSalidaSubmit}
              className="rounded-lg bg-red-600 px-7 py-3 text-sm font-bold text-white transition hover:bg-red-700 disabled:bg-slate-300"
            >
              {procesandoAcceso ? 'Registrando salida…' : 'Confirmar salida de la visita'}
            </button>
          </div>
        </div>
      )}

      {/* CASO C: PERSONA ENCONTRADA SIN ACCESO ABIERTO -> SELECCIONAR PACIENTE Y REGISTRAR ENTRADA */}
      {personaEncontrada && !tieneAccesoAbierto && (
        <div className="rounded-2xl border border-emerald-300 bg-white p-6 shadow-sm space-y-6">
          <div className="flex items-center justify-between border-b border-emerald-100 pb-4">
            <div className="flex items-center gap-3">
              <span className="flex h-10 w-10 items-center justify-center rounded-full bg-emerald-100 text-emerald-700">
                <CheckIcon />
              </span>
              <div>
                <h3 className="font-bold text-slate-900">Visitante verificado</h3>
                <p className="text-xs text-emerald-700">
                  Confirme al paciente hospitalizado que visitará en el{' '}
                  <strong>Módulo {moduloTurno || 'Asignado'}</strong>.
                </p>
              </div>
            </div>
            <span className="rounded-full bg-emerald-100 px-3 py-1 text-xs font-bold text-emerald-800">
              HABILITADO
            </span>
          </div>

          {/* FICHA DEL VISITANTE CON OPCIÓN DE CORREGIR NOMBRE */}
          <div className="rounded-xl border border-slate-100 bg-slate-50 p-4">
            {!modoEditarPersona ? (
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-lg font-bold text-slate-900">
                    {formatearNombrePersona(personaEncontrada.nombres, personaEncontrada.apellidos)}
                  </p>
                  <p className="text-xs text-slate-500 flex items-center gap-2 mt-0.5">
                    <span>
                      {personaEncontrada.tipo_documento} {personaEncontrada.numero_documento}
                    </span>
                    <span className="inline-flex items-center rounded bg-blue-100 px-1.5 py-0.5 text-[10px] font-bold text-blue-800">
                      Método: {metodoCaptura}
                    </span>
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setEditNombres(personaEncontrada.nombres)
                    setEditApellidos(personaEncontrada.apellidos)
                    setModoEditarPersona(true)
                  }}
                  className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold text-slate-600 hover:bg-slate-100"
                >
                  Corregir nombre
                </button>
              </div>
            ) : (
              <form onSubmit={handleActualizarPersona} className="space-y-3">
                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <label className="block text-[11px] font-bold uppercase text-slate-600">
                      Nombres
                    </label>
                    <input
                      type="text"
                      required
                      value={editNombres}
                      onChange={(e) => setEditNombres(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-blue-600"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold uppercase text-slate-600">
                      Apellidos
                    </label>
                    <input
                      type="text"
                      required
                      value={editApellidos}
                      onChange={(e) => setEditApellidos(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-blue-600"
                    />
                  </div>
                </div>
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setModoEditarPersona(false)}
                    className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-600"
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    disabled={actualizandoPersona}
                    className="rounded-lg bg-blue-700 px-3 py-1.5 text-xs font-bold text-white hover:bg-blue-800 disabled:opacity-50"
                  >
                    {actualizandoPersona ? 'Guardando…' : 'Guardar cambios'}
                  </button>
                </div>
              </form>
            )}
          </div>

          {/* RESUMEN DE MÓDULO Y MOTIVO OFICIAL */}
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="rounded-xl border border-blue-200 bg-blue-50/50 p-3.5">
              <span className="block text-[10px] font-bold uppercase tracking-wider text-blue-700">
                Módulo de Hospitalización (Turno Activo)
              </span>
              <p className="mt-1 text-sm font-extrabold text-blue-950">
                {moduloTurno || 'Módulo según paciente seleccionado'}
              </p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5">
              <span className="block text-[10px] font-bold uppercase tracking-wider text-slate-500">
                Motivo de Ingreso
              </span>
              <p className="mt-1 text-sm font-bold text-slate-800">
                Visita a paciente hospitalizado
              </p>
            </div>
          </div>

          {/* PACIENTE SELECCIONADO O BUSCADORES (SUGERENCIA FAMILIAR + BÚSQUEDA MANUAL) */}
          {pacienteSeleccionado ? (
            <div className="flex items-center justify-between rounded-xl border-2 border-emerald-400 bg-emerald-50/50 p-4">
              <div>
                <div className="flex items-center gap-2">
                  <span className="rounded bg-emerald-200 px-2 py-0.5 text-[10px] font-extrabold text-emerald-900 uppercase">
                    ✓ Paciente Confirmado
                  </span>
                  {pacienteSeleccionado.parentesco && (
                    <span className="rounded bg-blue-100 px-2 py-0.5 text-[10px] font-bold text-blue-800">
                      Vínculo: {pacienteSeleccionado.parentesco}
                    </span>
                  )}
                </div>
                <p className="mt-1.5 text-base font-extrabold text-slate-900">
                  {formatearNombrePersona(
                    pacienteSeleccionado.paciente_nombres,
                    pacienteSeleccionado.paciente_apellidos
                  )}
                </p>
                <p className="text-xs text-slate-600 mt-0.5">
                  HC: <strong>{pacienteSeleccionado.numero_historia}</strong> · Módulo:{' '}
                  <strong>{pacienteSeleccionado.area_nombre}</strong> · Sala:{' '}
                  <strong>{pacienteSeleccionado.sala}</strong> · Cama:{' '}
                  <strong>{pacienteSeleccionado.cama_numero}</strong>
                </p>
                <p className="mt-1 text-xs font-bold text-emerald-800">
                  Visitantes simultáneos: {pacienteSeleccionado.visitantes_actuales} /{' '}
                  {pacienteSeleccionado.cupo_maximo ?? 'Sin límite'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPacienteSeleccionado(null)}
                className="rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-bold text-slate-700 hover:bg-slate-100"
              >
                Cambiar paciente
              </button>
            </div>
          ) : (
            <div className="space-y-5">
              {/* 1. SUGERENCIAS AUTOMÁTICAS POR VÍNCULO FAMILIAR (RF B25) */}
              {pacientesSugeridos.length > 0 && (
                <div className="rounded-xl border border-indigo-200 bg-indigo-50/60 p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <div>
                      <h4 className="text-sm font-extrabold text-indigo-950 flex items-center gap-1.5">
                        Pacientes Sugeridos por Vínculo Familiar
                      </h4>
                      <p className="text-xs text-indigo-800">
                        Familiares registrados con internamiento activo en este módulo:
                      </p>
                    </div>
                    <span className="rounded-full bg-indigo-200 px-2.5 py-0.5 text-[11px] font-bold text-indigo-900">
                      {pacientesSugeridos.length} sugerencia{pacientesSugeridos.length === 1 ? '' : 's'}
                    </span>
                  </div>

                  <div className="divide-y divide-indigo-100 rounded-lg border border-indigo-200 bg-white overflow-hidden">
                    {pacientesSugeridos.map((item) => {
                      const cupoLleno =
                        item.cupo_maximo !== null && item.visitantes_actuales >= item.cupo_maximo
                      return (
                        <div
                          key={`sug-${item.id_hospitalizacion}`}
                          className={`flex items-center justify-between p-3.5 text-sm ${
                            cupoLleno ? 'bg-red-50/40 opacity-75' : 'hover:bg-indigo-50/50'
                          }`}
                        >
                          <div>
                            <div className="flex items-center gap-2">
                              <p className="font-bold text-slate-900">
                                {formatearNombrePersona(item.paciente_nombres, item.paciente_apellidos)}
                              </p>
                              {item.parentesco && (
                                <span className="rounded-md bg-indigo-100 px-2 py-0.5 text-[10px] font-bold text-indigo-800">
                                  {item.parentesco}
                                </span>
                              )}
                            </div>
                            <p className="text-xs text-slate-500 mt-0.5">
                              HC: {item.numero_historia} · Módulo {item.area_nombre} · Sala {item.sala} · Cama{' '}
                              {item.cama_numero}
                            </p>
                            <p
                              className={`text-[11px] font-semibold mt-0.5 ${
                                cupoLleno ? 'text-red-700' : 'text-emerald-700'
                              }`}
                            >
                              Visitas actuales: {item.visitantes_actuales} / {item.cupo_maximo ?? 'Sin límite'}
                            </p>
                          </div>

                          <button
                            type="button"
                            disabled={cupoLleno}
                            onClick={() => setPacienteSeleccionado(item)}
                            className={`rounded-lg px-4 py-2 text-xs font-bold ${
                              cupoLleno
                                ? 'cursor-not-allowed bg-slate-200 text-slate-500'
                                : 'bg-indigo-600 text-white hover:bg-indigo-700 shadow-xs'
                            }`}
                          >
                            {cupoLleno ? 'Cupo lleno' : 'Confirmar familiar'}
                          </button>
                        </div>
                      )
                    })}
                  </div>
                </div>
              )}

              {/* 2. BÚSQUEDA MANUAL DE PACIENTES EN EL MÓDULO (RF B26) */}
              <div className="rounded-xl border border-sky-200 bg-sky-50/60 p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h4 className="text-sm font-bold text-sky-950">
                    Buscar Paciente en el Módulo
                  </h4>
                  <div className="flex items-center gap-2">
                    {hayFiltroPaciente && (
                      <button
                        type="button"
                        onClick={() => {
                          setBusquedaPacNombres('')
                          setBusquedaPacApellidos('')
                          setBusquedaPacDni('')
                          setBusquedaPacHistoria('')
                        }}
                        className="text-xs font-semibold text-sky-700 hover:text-sky-950"
                      >
                        Limpiar
                      </button>
                    )}
                    {cargandoHosp && <span className="text-xs font-semibold text-sky-700">Consultando…</span>}
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
                  <div>
                    <label className="block text-[10px] font-bold uppercase tracking-wider text-sky-900/75">
                      Nombres
                    </label>
                    <input
                      type="text"
                      value={busquedaPacNombres}
                      onChange={(e) => setBusquedaPacNombres(e.target.value)}
                      onKeyDown={(e) => e.key === 'Enter' && (e.preventDefault(), handleBuscarPacienteManualServidor())}
                      placeholder="Ej. Elena"
                      className="mt-1 h-9 w-full rounded-lg border border-sky-300 bg-white px-3 text-xs outline-none focus:border-sky-600"
                    />
                  </div>

                  <div>
                    <label className="block text-[10px] font-bold uppercase tracking-wider text-sky-900/75">
                      Apellidos
                    </label>
                    <input
                      type="text"
                      value={busquedaPacApellidos}
                      onChange={(e) => setBusquedaPacApellidos(e.target.value)}
                      onKeyDown={(e) => e.key === 'Enter' && (e.preventDefault(), handleBuscarPacienteManualServidor())}
                      placeholder="Ej. Dolorier"
                      className="mt-1 h-9 w-full rounded-lg border border-sky-300 bg-white px-3 text-xs outline-none focus:border-sky-600"
                    />
                  </div>

                  <div>
                    <label className="block text-[10px] font-bold uppercase tracking-wider text-sky-900/75">
                      DNI / Documento
                    </label>
                    <input
                      type="text"
                      value={busquedaPacDni}
                      onChange={(e) => setBusquedaPacDni(e.target.value)}
                      placeholder="Ej. 21876543"
                      className="mt-1 h-9 w-full rounded-lg border border-sky-300 bg-white px-3 text-xs font-mono outline-none focus:border-sky-600"
                    />
                  </div>

                  <div>
                    <label className="block text-[10px] font-bold uppercase tracking-wider text-sky-900/75">
                      Historia Clínica
                    </label>
                    <input
                      type="text"
                      value={busquedaPacHistoria}
                      onChange={(e) => setBusquedaPacHistoria(e.target.value)}
                      placeholder="Ej. HC-2026-0203A"
                      className="mt-1 h-9 w-full rounded-lg border border-sky-300 bg-white px-3 text-xs font-mono outline-none focus:border-sky-600"
                    />
                  </div>
                </div>

                <div className="max-h-60 divide-y divide-sky-100 overflow-y-auto rounded-lg border border-sky-200 bg-white">
                  {pacientesFiltrados.length === 0 ? (
                    <p className="p-4 text-center text-xs text-slate-500">
                      No se encontraron pacientes internados en este módulo con ese criterio.
                    </p>
                  ) : (
                    pacientesFiltrados.map((item) => {
                      const cupoLleno =
                        item.cupo_maximo !== null && item.visitantes_actuales >= item.cupo_maximo
                      return (
                        <div
                          key={item.id_hospitalizacion}
                          className={`flex items-center justify-between p-3 text-sm ${
                            cupoLleno ? 'bg-red-50/40 opacity-75' : 'hover:bg-sky-50/70'
                          }`}
                        >
                          <div>
                            <p className="font-bold text-slate-900">
                              {formatearNombrePersona(item.paciente_nombres, item.paciente_apellidos)}
                            </p>
                            <p className="text-xs text-slate-500">
                              HC: {item.numero_historia} · Módulo {item.area_nombre} · Sala {item.sala} · Cama{' '}
                              {item.cama_numero}
                            </p>
                            <p
                              className={`text-[11px] font-semibold ${
                                cupoLleno ? 'text-red-700' : 'text-emerald-700'
                              }`}
                            >
                              Visitas actuales: {item.visitantes_actuales} / {item.cupo_maximo ?? 'Sin límite'}
                            </p>
                          </div>

                          <button
                            type="button"
                            disabled={cupoLleno}
                            onClick={() => setPacienteSeleccionado(item)}
                            className={`rounded-lg px-3.5 py-1.5 text-xs font-bold ${
                              cupoLleno
                                ? 'cursor-not-allowed bg-slate-200 text-slate-500'
                                : 'bg-sky-600 text-white hover:bg-sky-700'
                            }`}
                          >
                            {cupoLleno ? 'Cupo lleno' : 'Seleccionar'}
                          </button>
                        </div>
                      )
                    })
                  )}
                </div>
              </div>
            </div>
          )}

          {errorLocal && (
            <div className="rounded-xl border border-red-200 bg-red-50 p-3.5 text-sm font-medium text-red-700">
              {errorLocal}
            </div>
          )}

          <div className="flex flex-col-reverse justify-between gap-3 sm:flex-row pt-2">
            <button
              type="button"
              onClick={limpiarEstadoBusqueda}
              className="rounded-lg border border-slate-300 bg-white px-5 py-3 text-sm font-semibold text-slate-600 hover:bg-slate-50"
            >
              Otro documento
            </button>
            <button
              type="button"
              disabled={procesandoAcceso || !pacienteSeleccionado}
              onClick={handleRegistrarEntradaSubmit}
              className="rounded-lg bg-emerald-600 px-8 py-3 text-sm font-bold text-white transition hover:bg-emerald-700 disabled:cursor-not-allowed disabled:bg-slate-300"
            >
              {procesandoAcceso ? 'Registrando visita…' : 'Confirmar entrada al módulo'}
            </button>
          </div>
        </div>
      )}
    </div>
  )
}

/* =========================================================================
   3. VISTA VISITANTES (VISITANTES ACTIVOS POR ÁREA EN TIEMPO REAL)
========================================================================= */
function PersonasDentroVista({
  usuario,
  catalogos,
  onSolicitarSalida,
}: {
  usuario?: UsuarioSesion | null
  catalogos: CatalogosActivos | null
  onSolicitarSalida: (item: PresenteItem) => void
}) {
  const esAdmin = usuario?.rol === 'ADMINISTRADOR'
  const [presentes, setPresentes] = useState<PresenteItem[]>([])
  const [total, setTotal] = useState(0)
  const [pagina, setPagina] = useState(1)
  const [totalPaginas, setTotalPaginas] = useState(1)
  const [busqueda, setBusqueda] = useState('')
  const [idAreaFiltro, setIdAreaFiltro] = useState<number | ''>('')
  const [horario, setHorario] = useState<ConfigHorarioVisitas | null>(null)
  const [cargando, setCargando] = useState(true)

  const cargarPresentes = useCallback(
    async (p = pagina, silencioso = false) => {
      if (!silencioso) setCargando(true)
      try {
        const [res, horarioData] = await Promise.all([
          accesoService.listarPresentes({
            pagina: p,
            limite: 20,
            busqueda: busqueda.trim() || undefined,
            id_area: idAreaFiltro ? Number(idAreaFiltro) : undefined,
            todos: !idAreaFiltro,
          }),
          accesoService.obtenerHorarioVisitas().catch(() => null),
        ])
        setPresentes(res.data || [])
        setTotal(res.total || 0)
        setPagina(res.pagina || 1)
        setTotalPaginas(res.total_paginas || 1)
        if (horarioData) setHorario(horarioData)
      } catch (err) {
        console.error('Error cargando visitantes activos:', err)
      } finally {
        if (!silencioso) setCargando(false)
      }
    },
    [pagina, busqueda, idAreaFiltro]
  )

  useEffect(() => {
    cargarPresentes(1, false)
  }, [idAreaFiltro])

  useTiempoReal(() => cargarPresentes(pagina, true))

  const bloqueoFueraHorario = Boolean(horario?.fuera_de_horario && !esAdmin)
  const idAreaAsignada = usuario?.turno_activo?.id_area || null

  return (
    <div className="space-y-5">
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
        <div className="flex items-center gap-3">
          <h2 className="text-2xl font-bold text-slate-900">Visitantes Activos</h2>
          <span className="rounded-full bg-blue-100 px-2.5 py-0.5 text-xs font-bold text-blue-800">
            {total}
          </span>
        </div>
        <button
          type="button"
          onClick={() => cargarPresentes(pagina, false)}
          className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50 self-start sm:self-auto"
        >
          ↻ Actualizar
        </button>
      </div>

      {/* BANNER INFORMATIVO DE HORARIO LÍMITE IMPUESTO POR ADMINISTRACIÓN */}
      {horario && (
        <div
          className={`flex flex-wrap items-center justify-between gap-2 rounded-2xl border px-4 py-3 text-xs ${
            horario.fuera_de_horario
              ? 'border-amber-200 bg-amber-50 text-amber-900'
              : 'border-blue-100 bg-blue-50/70 text-blue-900'
          }`}
        >
          <div className="flex items-center gap-2">
            <span
              className={`h-2 w-2 rounded-full ${
                horario.fuera_de_horario ? 'bg-amber-500' : 'bg-emerald-500'
              }`}
            />
            <span>
              Horario límite de visitas fijado por Administración:{' '}
              <strong>{horario.hora_fin_visitas} (Hora Perú)</strong>
              {horario.cierre_automatico_activo
                ? ' · Cierre automático activo'
                : ' · Cierre automático pausado'}
            </span>
          </div>
          {bloqueoFueraHorario && (
            <span className="rounded-full bg-amber-200/80 px-2.5 py-0.5 text-[11px] font-bold text-amber-950">
              Cierre fuera de horario restringido a Administrador
            </span>
          )}
        </div>
      )}

      {/* FILTRO POR ÁREA EN PÍLDORAS + BUSCADOR */}
      <div className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setIdAreaFiltro('')}
            className={`rounded-full px-3.5 py-1.5 text-xs font-bold transition ${
              idAreaFiltro === ''
                ? 'bg-blue-700 text-white shadow-2xs'
                : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
            }`}
          >
            Todas las áreas
          </button>
          {catalogos?.areasServicio.map((a) => {
            const activo = idAreaFiltro === a.id_area
            return (
              <button
                key={a.id_area}
                type="button"
                onClick={() => setIdAreaFiltro(activo ? '' : a.id_area)}
                className={`rounded-full px-3.5 py-1.5 text-xs font-semibold transition ${
                  activo
                    ? 'bg-blue-700 text-white shadow-2xs'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
              >
                {a.nombre}
              </button>
            )
          })}
        </div>

        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <input
            type="text"
            value={busqueda}
            onChange={(e) => setBusqueda(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && cargarPresentes(1, false)}
            placeholder="Buscar visitante por DNI o nombre y presiona Enter…"
            className="w-full flex-1 rounded-xl border border-slate-300 bg-slate-50 px-3.5 py-2.5 text-sm outline-none focus:border-blue-600 focus:bg-white"
          />
          <button
            type="button"
            onClick={() => cargarPresentes(1, false)}
            className="rounded-xl bg-blue-700 px-5 py-2.5 text-sm font-bold text-white hover:bg-blue-800 shrink-0"
          >
            Buscar
          </button>
        </div>
      </div>

      {/* TABLA / TARJETAS DE VISITANTES ACTIVOS */}
      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        {/* VISTA MÓVIL EN TARJETAS (PANTALLAS PEQUEÑAS / CELULAR) */}
        <div className="divide-y divide-slate-100 sm:hidden">
          {cargando ? (
            <p className="p-8 text-center text-xs text-slate-400">Cargando visitantes…</p>
          ) : presentes.length === 0 ? (
            <p className="p-8 text-center text-xs text-slate-400">
              No se encontraron visitantes activos con los filtros indicados.
            </p>
          ) : (
            presentes.map((p) => (
              <div key={p.id_acceso} className="p-4 space-y-3 bg-white">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-bold text-slate-900 leading-snug truncate">
                      {formatearNombrePersona(p.nombres, p.apellidos)}
                    </p>
                    <p className="text-xs font-mono font-semibold text-blue-700 mt-0.5">
                      {p.tipo_documento} {p.numero_documento}
                    </p>
                    {p.paciente_visitado && (
                      <p className="text-xs text-amber-800 font-medium mt-1 truncate">
                        Visita a: {p.paciente_visitado}
                      </p>
                    )}
                  </div>
                  <span className="shrink-0 rounded-full bg-blue-50 px-2.5 py-0.5 text-[11px] font-bold text-blue-800 border border-blue-100">
                    {formatearMinutosPermanencia(p.minutos_dentro)}
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-2 text-xs bg-slate-50 p-2.5 rounded-xl border border-slate-100 text-slate-600">
                  <div>
                    <span className="text-[10px] uppercase font-bold text-slate-400 block">Área</span>
                    <span className="font-semibold text-slate-800 truncate block">{p.area}</span>
                  </div>
                  <div>
                    <span className="text-[10px] uppercase font-bold text-slate-400 block">Ingreso</span>
                    <span className="font-semibold text-slate-800 block">{formatearHoraPeru(p.entrada_utc)}</span>
                  </div>
                </div>

                {bloqueoFueraHorario ? (
                  <p className="rounded-xl border border-amber-200 bg-amber-50 py-2 text-center text-[11px] font-semibold text-amber-800">
                    Fuera de horario · Cierre reservado a Administración
                  </p>
                ) : !esAdmin && idAreaAsignada && Number(p.id_area) !== Number(idAreaAsignada) ? (
                  <p className="rounded-xl border border-slate-200 bg-slate-50 py-2 text-center text-[11px] font-semibold text-slate-500">
                    Módulo {p.area} (solo lectura)
                  </p>
                ) : (
                  <button
                    type="button"
                    onClick={() => onSolicitarSalida(p)}
                    className="w-full flex items-center justify-center gap-2 rounded-xl bg-red-600 py-3 text-xs font-bold text-white shadow-sm hover:bg-red-700 active:scale-[0.99] transition"
                  >
                    <ExitIcon />
                    Registrar salida
                  </button>
                )}
              </div>
            ))
          )}
        </div>

        {/* TABLA COMPLETA EN PANTALLAS TABLET / ESCRITORIO */}
        <div className="hidden sm:block overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-200 bg-slate-50 text-xs font-bold uppercase text-slate-500">
              <tr>
                <th className="px-5 py-3.5">Visitante</th>
                <th className="px-5 py-3.5">Documento</th>
                <th className="px-5 py-3.5">Área / Módulo</th>
                <th className="px-5 py-3.5">Motivo</th>
                <th className="px-5 py-3.5">Entrada (Perú)</th>
                <th className="px-5 py-3.5">Permanencia</th>
                <th className="px-5 py-3.5 text-right">Acción</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {cargando ? (
                <tr>
                  <td colSpan={7} className="p-8 text-center text-slate-400">
                    Cargando visitantes activos…
                  </td>
                </tr>
              ) : presentes.length === 0 ? (
                <tr>
                  <td colSpan={7} className="p-8 text-center text-slate-400">
                    No se encontraron visitantes activos con los filtros indicados.
                  </td>
                </tr>
              ) : (
                presentes.map((p) => (
                  <tr key={p.id_acceso} className="hover:bg-slate-50/80">
                    <td className="px-5 py-4 font-semibold text-slate-900">
                      {formatearNombrePersona(p.nombres, p.apellidos)}
                      {p.paciente_visitado && (
                        <p className="text-xs font-normal text-amber-700">
                          Visita a: {formatearNombrePersona(p.paciente_visitado)}
                        </p>
                      )}
                    </td>
                    <td className="px-5 py-4 font-mono text-slate-600">
                      {p.tipo_documento} {p.numero_documento}
                    </td>
                    <td className="px-5 py-4 text-slate-700 font-semibold">{p.area}</td>
                    <td className="px-5 py-4 text-slate-600">{p.motivo}</td>
                    <td className="px-5 py-4 text-slate-600">
                      {formatearHoraPeru(p.entrada_utc)}
                    </td>
                    <td className="px-5 py-4 font-semibold text-slate-800">
                      {formatearMinutosPermanencia(p.minutos_dentro)}
                    </td>
                    <td className="px-5 py-4 text-right">
                      {bloqueoFueraHorario ? (
                        <span className="inline-block rounded-lg bg-amber-50 border border-amber-200 px-2.5 py-1 text-[11px] font-semibold text-amber-800">
                          Solo Admin
                        </span>
                      ) : !esAdmin && idAreaAsignada && Number(p.id_area) !== Number(idAreaAsignada) ? (
                        <span className="inline-block rounded-lg bg-slate-100 px-2.5 py-1 text-[11px] font-semibold text-slate-500">
                          Otro módulo
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => onSolicitarSalida(p)}
                          className="rounded-lg bg-red-50 px-3 py-1.5 text-xs font-bold text-red-700 transition hover:bg-red-600 hover:text-white"
                        >
                          Registrar salida
                        </button>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* PAGINACIÓN */}
        {totalPaginas > 1 && (
          <div className="flex items-center justify-between border-t border-slate-200 px-6 py-4 text-xs font-semibold text-slate-500">
            <span>
              Página {pagina} de {totalPaginas} ({total} registros)
            </span>
            <div className="flex gap-2">
              <button
                type="button"
                disabled={pagina <= 1}
                onClick={() => cargarPresentes(pagina - 1, false)}
                className="rounded border border-slate-300 bg-white px-3 py-1.5 disabled:opacity-50"
              >
                Anterior
              </button>
              <button
                type="button"
                disabled={pagina >= totalPaginas}
                onClick={() => cargarPresentes(pagina + 1, false)}
                className="rounded border border-slate-300 bg-white px-3 py-1.5 disabled:opacity-50"
              >
                Siguiente
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}

/* =========================================================================
   4. VISTA HISTORIAL DE ACCESOS
========================================================================= */
function HistorialVista({
  catalogos,
}: {
  catalogos: CatalogosActivos | null
}) {
  const [historial, setHistorial] = useState<HistorialItem[]>([])
  const [total, setTotal] = useState(0)
  const [pagina, setPagina] = useState(1)
  const [totalPaginas, setTotalPaginas] = useState(1)
  const [busqueda, setBusqueda] = useState('')
  const [idAreaFiltro, setIdAreaFiltro] = useState<number | ''>('')
  const [estadoFiltro, setEstadoFiltro] = useState<'TODOS' | 'DENTRO' | 'SALIO'>('TODOS')
  const [fechaInicio, setFechaInicio] = useState('')
  const [fechaFin, setFechaFin] = useState('')
  const [cargando, setCargando] = useState(true)

  async function cargarHistorial(p = pagina) {
    setCargando(true)
    try {
      const res = await accesoService.listarHistorial({
        pagina: p,
        limite: 20,
        busqueda: busqueda.trim() || undefined,
        id_area: idAreaFiltro ? Number(idAreaFiltro) : undefined,
        estado: estadoFiltro,
        fecha_inicio: fechaInicio ? inicioDiaPeruIso(fechaInicio) : undefined,
        fecha_fin: fechaFin ? finDiaPeruIso(fechaFin) : undefined,
      })
      setHistorial(res.data)
      setTotal(res.total)
      setPagina(res.pagina)
      setTotalPaginas(res.total_paginas || 1)
    } catch (err) {
      console.error('Error cargando historial:', err)
    } finally {
      setCargando(false)
    }
  }

  useEffect(() => {
    cargarHistorial(1)
  }, [idAreaFiltro, estadoFiltro, fechaInicio, fechaFin])

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-2xl font-bold text-slate-900">Historial de Accesos</h2>
      </div>

      {/* FILTROS DE HISTORIAL */}
      <div className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 shadow-sm space-y-3">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-12 lg:items-end">
          <div className="sm:col-span-2 lg:col-span-3">
            <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500">
              Búsqueda
            </label>
            <input
              type="text"
              value={busqueda}
              onChange={(e) => setBusqueda(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && cargarHistorial(1)}
              placeholder="DNI o apellidos…"
              className="mt-1 h-10 w-full rounded-xl border border-slate-300 bg-slate-50 px-3 text-sm outline-none transition focus:border-blue-600 focus:bg-white"
            />
          </div>

          <div className="lg:col-span-2">
            <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500">
              Área
            </label>
            <select
              value={idAreaFiltro}
              onChange={(e) => setIdAreaFiltro(e.target.value ? Number(e.target.value) : '')}
              className="mt-1 h-10 w-full rounded-xl border border-slate-300 bg-slate-50 px-3 text-sm font-semibold text-slate-800 outline-none transition focus:border-blue-600 focus:bg-white"
            >
              <option value="">Todas</option>
              {catalogos?.areasServicio.map((a) => (
                <option key={a.id_area} value={a.id_area}>
                  {a.nombre}
                </option>
              ))}
            </select>
          </div>

          <div className="lg:col-span-2">
            <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500">
              Estado
            </label>
            <select
              value={estadoFiltro}
              onChange={(e) => setEstadoFiltro(e.target.value as any)}
              className="mt-1 h-10 w-full rounded-xl border border-slate-300 bg-slate-50 px-3 text-sm font-semibold text-slate-800 outline-none transition focus:border-blue-600 focus:bg-white"
            >
              <option value="TODOS">Todos</option>
              <option value="DENTRO">Aún dentro</option>
              <option value="SALIO">Salida registrada</option>
            </select>
          </div>

          <div className="lg:col-span-2">
            <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500">
              Desde
            </label>
            <input
              type="date"
              value={fechaInicio}
              onChange={(e) => setFechaInicio(e.target.value)}
              className="mt-1 h-10 w-full rounded-xl border border-slate-300 bg-slate-50 px-2.5 text-sm outline-none transition focus:border-blue-600 focus:bg-white"
            />
          </div>

          <div className="lg:col-span-2">
            <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500">
              Hasta
            </label>
            <input
              type="date"
              value={fechaFin}
              onChange={(e) => setFechaFin(e.target.value)}
              className="mt-1 h-10 w-full rounded-xl border border-slate-300 bg-slate-50 px-2.5 text-sm outline-none transition focus:border-blue-600 focus:bg-white"
            />
          </div>

          <div className="sm:col-span-2 lg:col-span-1">
            <button
              type="button"
              onClick={() => cargarHistorial(1)}
              className="h-10 w-full rounded-xl bg-blue-700 px-3 text-xs font-bold text-white shadow-xs transition hover:bg-blue-800 active:scale-[0.98]"
            >
              Filtrar
            </button>
          </div>
        </div>

        {(busqueda || idAreaFiltro || estadoFiltro !== 'TODOS' || fechaInicio || fechaFin) && (
          <div className="flex justify-end border-t border-slate-100 pt-2.5">
            <button
              type="button"
              onClick={() => {
                setBusqueda('')
                setIdAreaFiltro('')
                setEstadoFiltro('TODOS')
                setFechaInicio('')
                setFechaFin('')
              }}
              className="text-xs font-semibold text-slate-500 hover:text-blue-700 transition"
            >
              Limpiar filtros
            </button>
          </div>
        )}
      </div>

      {/* TABLA / TARJETAS DE HISTORIAL */}
      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        {/* VISTA MÓVIL EN TARJETAS (PANTALLAS PEQUEÑAS / CELULAR) */}
        <div className="divide-y divide-slate-100 sm:hidden">
          {cargando ? (
            <p className="p-8 text-center text-xs text-slate-400">Cargando historial…</p>
          ) : historial.length === 0 ? (
            <p className="p-8 text-center text-xs text-slate-400">No hay registros en el historial.</p>
          ) : (
            historial.map((item) => (
              <div key={item.id_acceso} className="p-4 space-y-2.5 bg-white">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-bold text-slate-900 leading-snug truncate">
                      {formatearNombrePersona(item.nombres, item.apellidos)}
                    </p>
                    <p className="text-xs font-mono font-semibold text-slate-600 mt-0.5">
                      {item.tipo_documento} {item.numero_documento}
                    </p>
                  </div>
                  <span
                    className={`shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                      item.estado === 'DENTRO'
                        ? 'bg-emerald-100 text-emerald-800 border border-emerald-200'
                        : 'bg-slate-100 text-slate-600 border border-slate-200'
                    }`}
                  >
                    {item.estado === 'DENTRO' ? 'Dentro' : 'Salió'}
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-2 text-xs bg-slate-50 p-2.5 rounded-xl border border-slate-100 text-slate-600">
                  <div>
                    <span className="text-[10px] uppercase font-bold text-slate-400 block">Área / Motivo</span>
                    <span className="font-semibold text-slate-800 truncate block">{item.area}</span>
                    <span className="text-[11px] text-slate-500 block truncate">{item.motivo}</span>
                  </div>
                  <div>
                    <span className="text-[10px] uppercase font-bold text-slate-400 block">Permanencia</span>
                    <span className="font-semibold text-slate-800 block">
                      {formatearMinutosPermanencia(item.minutos_permanencia)}
                    </span>
                    <span className="text-[10px] text-slate-400 block">
                      Entrada: {formatearHoraPeru(item.entrada_utc)}
                    </span>
                  </div>
                </div>
              </div>
            ))
          )}
        </div>

        {/* TABLA COMPLETA EN PANTALLAS TABLET / ESCRITORIO */}
        <div className="hidden sm:block overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-bold uppercase tracking-wider text-slate-500">
              <tr>
                <th className="px-4 py-3.5">Visitante</th>
                <th className="px-4 py-3.5 whitespace-nowrap">Documento</th>
                <th className="px-4 py-3.5 whitespace-nowrap">Área</th>
                <th className="px-4 py-3.5 whitespace-nowrap">Entrada (Perú)</th>
                <th className="px-4 py-3.5 whitespace-nowrap">Salida (Perú)</th>
                <th className="px-4 py-3.5 whitespace-nowrap">Permanencia</th>
                <th className="px-4 py-3.5 text-center whitespace-nowrap">Estado</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {cargando ? (
                <tr>
                  <td colSpan={7} className="p-8 text-center text-slate-400">
                    Cargando historial…
                  </td>
                </tr>
              ) : historial.length === 0 ? (
                <tr>
                  <td colSpan={7} className="p-8 text-center text-slate-400">
                    No hay registros en el historial.
                  </td>
                </tr>
              ) : (
                historial.map((item) => (
                  <tr key={item.id_acceso} className="hover:bg-slate-50/80 transition">
                    <td className="px-4 py-3.5 align-middle">
                      <p className="font-semibold text-slate-900 leading-snug">
                        {formatearNombrePersona(item.nombres, item.apellidos)}
                      </p>
                      <p className="mt-0.5 text-xs text-slate-500 max-w-[260px] truncate">
                        {item.motivo}
                      </p>
                    </td>
                    <td className="px-4 py-3.5 align-middle whitespace-nowrap font-mono text-xs font-semibold text-slate-600">
                      {item.tipo_documento} {item.numero_documento}
                    </td>
                    <td className="px-4 py-3.5 align-middle whitespace-nowrap font-medium text-slate-700">
                      {item.area}
                    </td>
                    <td className="px-4 py-3.5 align-middle whitespace-nowrap tabular-nums text-xs text-slate-600">
                      {formatearFechaHoraPeru(item.entrada_utc)}
                    </td>
                    <td className="px-4 py-3.5 align-middle whitespace-nowrap tabular-nums text-xs text-slate-600">
                      {item.salida_utc ? formatearFechaHoraPeru(item.salida_utc) : '—'}
                    </td>
                    <td className="px-4 py-3.5 align-middle whitespace-nowrap font-semibold text-slate-800">
                      {formatearMinutosPermanencia(item.minutos_permanencia)}
                    </td>
                    <td className="px-4 py-3.5 align-middle text-center whitespace-nowrap">
                      <span
                        className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-bold ${
                          item.estado === 'DENTRO'
                            ? 'bg-emerald-100 text-emerald-800'
                            : 'bg-slate-100 text-slate-600'
                        }`}
                      >
                        {item.estado === 'DENTRO' ? 'Dentro' : 'Salió'}
                      </span>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {totalPaginas > 1 && (
          <div className="flex items-center justify-between border-t border-slate-200 px-6 py-4 text-xs font-semibold text-slate-500">
            <span>
              Página {pagina} de {totalPaginas} ({total} movimientos)
            </span>
            <div className="flex gap-2">
              <button
                type="button"
                disabled={pagina <= 1}
                onClick={() => cargarHistorial(pagina - 1)}
                className="rounded border border-slate-300 bg-white px-3 py-1.5 disabled:opacity-50"
              >
                Anterior
              </button>
              <button
                type="button"
                disabled={pagina >= totalPaginas}
                onClick={() => cargarHistorial(pagina + 1)}
                className="rounded border border-slate-300 bg-white px-3 py-1.5 disabled:opacity-50"
              >
                Siguiente
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}

/* =========================================================================
   COMPONENTES Y BOTONES AUXILIARES
========================================================================= */
function MenuButton({
  active,
  onClick,
  icon,
  children,
}: {
  active: boolean
  onClick: () => void
  icon: React.ReactNode
  children: React.ReactNode
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`flex w-full items-center gap-3 rounded-lg px-3 py-3 text-left text-sm font-medium transition ${
        active
          ? 'bg-blue-600 text-white'
          : 'text-slate-300 hover:bg-white/10 hover:text-white'
      }`}
    >
      {icon}
      {children}
    </button>
  )
}

function CheckIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
      <path d="M20 6L9 17l-5-5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

function HomeIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
      <path d="M3 11l9-8 9 8" />
      <path d="M5 10v10h14V10" />
    </svg>
  )
}

function EntryIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
      <path d="M12 5v14M5 12h14" strokeLinecap="round" />
    </svg>
  )
}

function PeopleIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
      <circle cx="9" cy="8" r="4" />
      <path d="M2 21v-2a7 7 0 0114 0v2" />
      <path d="M16 4a4 4 0 010 8" />
    </svg>
  )
}

function HistoryIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v5l3 2" strokeLinecap="round" />
    </svg>
  )
}

function ExitIcon() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
      <path d="M10 17l5-5-5-5" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M15 12H3" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M14 4h5a2 2 0 012 2v12a2 2 0 01-2 2h-5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

function MenuIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
      <path d="M4 6h16M4 12h16M4 18h16" strokeLinecap="round" />
    </svg>
  )
}

function ScanIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
      <path d="M4 8V4h4M16 4h4v4M20 16v4h-4M8 20H4v-4" strokeLinecap="round" />
      <path d="M7 12h10" strokeLinecap="round" />
    </svg>
  )
}

function BedIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
      <path d="M3 7v11M21 18v-5a3 3 0 00-3-3H3M3 14h18" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="7.5" cy="10.5" r="1.5" />
    </svg>
  )
}
