import { useEffect, useState } from 'react'
import ControlAccesoPage from './pages/ControlAccesoPage'
import LoginPage from './pages/LoginPage'
import AdminPage from './pages/admin/AdminPage'
import { authService } from './services/auth.service'
import { UsuarioSesion } from './types/api'

export default function App() {
  const [usuario, setUsuario] = useState<UsuarioSesion | null>(null)
  const [cargando, setCargando] = useState(true)

  useEffect(() => {
    async function restaurarSesion() {
      const token = authService.getToken()
      if (!token) {
        setCargando(false)
        return
      }

      try {
        const u = await authService.getMe()
        setUsuario(u)
      } catch (err) {
        console.warn('La sesión guardada ya no es válida:', err)
        authService.logout()
        setUsuario(null)
      } finally {
        setCargando(false)
      }
    }

    restaurarSesion()

    function handleAuthExpirada() {
      authService.logout()
      setUsuario(null)
    }

    window.addEventListener('rezola:auth-expired', handleAuthExpirada)
    return () => {
      window.removeEventListener('rezola:auth-expired', handleAuthExpirada)
    }
  }, [])

  function handleLogin(nuevoUsuario: UsuarioSesion) {
    setUsuario(nuevoUsuario)
  }

  function handleLogout() {
    authService.logout()
    setUsuario(null)
  }

  if (cargando) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-900 text-white">
        <div className="flex flex-col items-center gap-4">
          <div className="w-10 h-10 border-4 border-sky-400 border-t-transparent rounded-full animate-spin" />
          <p className="text-sm text-slate-300 font-medium">Verificando sesión hospitalaria…</p>
        </div>
      </div>
    )
  }

  if (usuario) {
    if (usuario.rol === 'ADMINISTRADOR') {
      return <AdminPage usuario={usuario} onLogout={handleLogout} />
    }

    if (usuario.rol === 'VIGILANTE') {
      return <ControlAccesoPage usuario={usuario} onLogout={handleLogout} />
    }

    if (usuario.rol === 'ESTADISTICA') {
      return (
        <AdminPage
          usuario={usuario}
          vistaInicial="reportes"
          onLogout={handleLogout}
        />
      )
    }
  }

  return <LoginPage onLogin={handleLogin} />
}