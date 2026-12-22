import { useEffect, useRef, useState } from 'react'
import ModulosPacientesVista from '../../components/ModulosPacientesVista'
import AdminDashboard from './AdminDashboard'
import MonitoreoAccesos from './MonitoreoAccesos'
import Reportes from './Reportes'
import Usuarios from './Usuarios'
import { RolUsuario, UsuarioSesion } from '../../types/api'

const nombreRol: Record<RolUsuario, string> = {
  VIGILANTE: 'Vigilante',
  ADMINISTRADOR: 'Administrador',
  ESTADISTICA: 'Estadística',
}

type VistaAdmin =
  | 'dashboard'
  | 'pacientes'
  | 'monitoreo'
  | 'usuarios'
  | 'reportes'

type AdminPageProps = {
  usuario?: UsuarioSesion | null
  onLogout: () => void
  vistaInicial?: VistaAdmin
}

export default function AdminPage({
  usuario,
  onLogout,
  vistaInicial = 'dashboard',
}: AdminPageProps) {
  const [vista, setVista] = useState<VistaAdmin>(vistaInicial)
  const [menuMovil, setMenuMovil] = useState(false)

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

  const esEstadistica = usuario?.rol === 'ESTADISTICA'

  function cambiarVista(nuevaVista: VistaAdmin) {
    if (
      esEstadistica &&
      (nuevaVista === 'usuarios' || nuevaVista === 'monitoreo' || nuevaVista === 'pacientes')
    ) {
      return
    }
    setVista(nuevaVista)
    setMenuMovil(false)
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
            <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-sky-400 truncate">
              Sistema Hospitalario
            </p>
            <h1 className="mt-0.5 text-base font-bold text-white leading-tight truncate">
              {esEstadistica ? 'Estadística' : 'Administración'}
            </h1>
            <p className="mt-0.5 text-[11px] text-slate-400 truncate">
              Hospital Regional Rezola
            </p>
          </div>
        </div>

        {/* Navegación */}
        <nav className="flex-1 space-y-2 p-4">
          <AdminMenuButton
            active={vista === 'dashboard'}
            onClick={() => cambiarVista('dashboard')}
            icon={<DashboardIcon />}
          >
            Inicio
          </AdminMenuButton>

          {!esEstadistica && (
            <AdminMenuButton
              active={vista === 'pacientes'}
              onClick={() => cambiarVista('pacientes')}
              icon={<HospitalBedIcon />}
            >
              Pacientes
            </AdminMenuButton>
          )}

          {!esEstadistica && (
            <AdminMenuButton
              active={vista === 'monitoreo'}
              onClick={() => cambiarVista('monitoreo')}
              icon={<MonitorIcon />}
            >
              Visitantes
            </AdminMenuButton>
          )}

          {!esEstadistica && (
            <AdminMenuButton
              active={vista === 'usuarios'}
              onClick={() => cambiarVista('usuarios')}
              icon={<UsersIcon />}
            >
              Operadores y Módulos
            </AdminMenuButton>
          )}

          <AdminMenuButton
            active={vista === 'reportes'}
            onClick={() => cambiarVista('reportes')}
            icon={<ReportIcon />}
          >
            Reportes
          </AdminMenuButton>
        </nav>
      </aside>

      {/* MENÚ MÓVIL */}
      {menuMovil && (
        <div className="fixed inset-0 z-50 lg:hidden print:hidden">
          <button
            type="button"
            aria-label="Cerrar menú"
            className="absolute inset-0 bg-slate-950/50"
            onClick={() => setMenuMovil(false)}
          />
          <aside className="relative flex h-full w-72 flex-col bg-[#0d1f3c] shadow-2xl">
            <div className="flex items-center justify-between border-b border-white/10 p-4">
              <div className="flex items-center gap-3 min-w-0">
                <img
                  src="/logo-sistema.png"
                  alt="Logo Control de Accesos Rezola"
                  className="h-11 w-11 shrink-0 object-contain drop-shadow-sm"
                />
                <div className="min-w-0">
                  <p className="text-[10px] font-semibold uppercase tracking-widest text-sky-400 truncate">
                    Hospital Rezola
                  </p>
                  <p className="mt-0.5 font-bold text-white truncate">
                    {esEstadistica ? 'Estadística' : 'Administración'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setMenuMovil(false)}
                className="text-2xl text-slate-300"
              >
                ×
              </button>
            </div>

            <nav className="flex-1 space-y-2 p-4">
              <AdminMenuButton
                active={vista === 'dashboard'}
                onClick={() => cambiarVista('dashboard')}
                icon={<DashboardIcon />}
              >
                Inicio
              </AdminMenuButton>
              {!esEstadistica && (
                <AdminMenuButton
                  active={vista === 'pacientes'}
                  onClick={() => cambiarVista('pacientes')}
                  icon={<HospitalBedIcon />}
                >
                  Pacientes
                </AdminMenuButton>
              )}
              {!esEstadistica && (
                <AdminMenuButton
                  active={vista === 'monitoreo'}
                  onClick={() => cambiarVista('monitoreo')}
                  icon={<MonitorIcon />}
                >
                  Visitantes
                </AdminMenuButton>
              )}
              {!esEstadistica && (
                <AdminMenuButton
                  active={vista === 'usuarios'}
                  onClick={() => cambiarVista('usuarios')}
                  icon={<UsersIcon />}
                >
                  Operadores y Módulos
                </AdminMenuButton>
              )}
              <AdminMenuButton
                active={vista === 'reportes'}
                onClick={() => cambiarVista('reportes')}
                icon={<ReportIcon />}
              >
                Reportes
              </AdminMenuButton>
            </nav>
          </aside>
        </div>
      )}

      {/* CONTENIDO PRINCIPAL */}
      <div className="lg:pl-64 print:pl-0">
        {/* Cabecera */}
        <header className="sticky top-0 z-20 border-b border-slate-200 bg-white print:hidden">
          <div className="flex min-h-16 items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
            <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
              <button
                type="button"
                onClick={() => setMenuMovil(true)}
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-slate-200 lg:hidden"
                aria-label="Abrir menú"
              >
                <MenuIcon />
              </button>
              <img
                src="/logo-sistema.png"
                alt="Logo Control de Accesos Rezola"
                className="h-10 w-10 shrink-0 object-contain lg:hidden"
              />
              <div className="min-w-0">
                <p className="text-sm font-bold text-slate-800">Hospital Regional Rezola</p>
                <p className="hidden text-xs text-slate-500 sm:block">
                  {esEstadistica ? 'Módulo de Supervisión Estadística' : 'Panel de Administración Central'}
                </p>
              </div>
            </div>

            {/* PERFIL DE USUARIO Y BOTÓN CERRAR SESIÓN VISIBLE */}
            <div className="flex items-center gap-3 shrink-0">
              {/* PERFIL DE USUARIO */}
              <div className="flex items-center gap-2.5 rounded-xl border border-slate-200 bg-slate-50/80 px-3 py-1.5">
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
                  {usuario?.nombres ? usuario.nombres.charAt(0).toUpperCase() : 'A'}
                </button>

                <div className="hidden h-8 w-8 shrink-0 items-center justify-center rounded-full bg-blue-700 text-xs font-bold text-white shadow-xs sm:flex">
                  {usuario?.nombres ? usuario.nombres.charAt(0).toUpperCase() : 'A'}
                </div>

                <div
                  className={`${usuarioMovilExpandido ? 'block' : 'hidden'} min-w-0 max-w-[42vw] text-left sm:block sm:max-w-none`}
                >
                  <p className="break-words text-xs font-bold text-slate-900 sm:max-w-[150px] sm:truncate">
                    {usuario
                      ? `${usuario.nombres} ${usuario.apellidos}`
                      : 'Administrador General'}
                  </p>
                  <span className="inline-block rounded bg-blue-100 px-1.5 py-0.2 text-[10px] font-bold uppercase tracking-wide text-blue-800">
                    {usuario ? nombreRol[usuario.rol] : 'Administrador'}
                  </span>
                </div>
              </div>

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

        {/* Pantallas Conectadas */}
        <main className="p-4 sm:p-6 lg:p-8 print:p-0">
          {vista === 'dashboard' && <AdminDashboard usuario={usuario} />}

          {vista === 'pacientes' && !esEstadistica && <ModulosPacientesVista />}

          {vista === 'monitoreo' && <MonitoreoAccesos usuario={usuario} />}

          {vista === 'usuarios' && !esEstadistica && <Usuarios />}

          {vista === 'reportes' && <Reportes />}
        </main>
      </div>
    </div>
  )
}

function AdminMenuButton({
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

function DashboardIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
      <rect x="3" y="3" width="7" height="9" rx="1" />
      <rect x="14" y="3" width="7" height="5" rx="1" />
      <rect x="14" y="12" width="7" height="9" rx="1" />
      <rect x="3" y="16" width="7" height="5" rx="1" />
    </svg>
  )
}

function MonitorIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
      <rect x="2" y="3" width="20" height="14" rx="2" />
      <path d="M8 21h8M12 17v4" strokeLinecap="round" />
    </svg>
  )
}

function UsersIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
      <circle cx="9" cy="7" r="4" />
      <path d="M2 21v-2a7 7 0 0114 0v2" />
      <path d="M16 3.13a4 4 0 010 7.75" />
      <path d="M21 21v-2a6.97 6.97 0 00-3.5-6.05" />
    </svg>
  )
}

function ReportIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
      <path d="M18 20V10M12 20V4M6 20v-6" strokeLinecap="round" />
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

function HospitalBedIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
      <path d="M3 7v11M21 18v-5a3 3 0 00-3-3H3M3 14h18" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="7.5" cy="10.5" r="1.5" />
    </svg>
  )
}