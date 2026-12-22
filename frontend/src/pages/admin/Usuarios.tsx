import { useEffect, useState } from 'react'
import { catalogoService } from '../../services/catalogo.service'
import { usuarioService } from '../../services/usuario.service'
import { AreaServicio, CrearUsuarioDTO, RolUsuario, TurnoItem, UsuarioItem } from '../../types/api'

export default function Usuarios() {
  const [usuarios, setUsuarios] = useState<UsuarioItem[]>([])
  const [modulos, setModulos] = useState<AreaServicio[]>([])
  const [turnos, setTurnos] = useState<TurnoItem[]>([])
  const [cargando, setCargando] = useState(true)
  const [modalAbierto, setModalAbierto] = useState(false)
  const [error, setError] = useState('')
  const [exito, setExito] = useState('')

  // Formulario nuevo usuario
  const [codigoRol, setCodigoRol] = useState<RolUsuario>('VIGILANTE')
  const [nombreUsuario, setNombreUsuario] = useState('')
  const [password, setPassword] = useState('')
  const [nombres, setNombres] = useState('')
  const [apellidos, setApellidos] = useState('')
  const [idModuloInicial, setIdModuloInicial] = useState<number | ''>('')
  const [creando, setCreando] = useState(false)
  const [asignandoId, setAsignandoId] = useState<number | null>(null)

  async function cargarDatos() {
    setCargando(true)
    setError('')
    try {
      const [usersData, catData, turnosData] = await Promise.all([
        usuarioService.listarUsuarios(),
        catalogoService.obtenerCatalogos(),
        catalogoService.listarTurnos().catch(() => []),
      ])
      setUsuarios(usersData)
      setModulos(catData.areasServicio)
      setTurnos(turnosData)
      if (catData.areasServicio.length > 0 && !idModuloInicial) {
        setIdModuloInicial(catData.areasServicio[0].id_area)
      }
    } catch (err: any) {
      setError(err.message || 'Error al listar operadores y módulos.')
    } finally {
      setCargando(false)
    }
  }

  useEffect(() => {
    cargarDatos()
  }, [])

  function obtenerTurnoVigenteDeUsuario(idUsuario: number): TurnoItem | undefined {
    return turnos.find((t) => t.id_usuario === idUsuario && t.vigente_ahora && !t.cerrado)
  }

  async function handleAsignarModulo(idUsuario: number, idArea: number, nombreUsuarioLabel: string) {
    setAsignandoId(idUsuario)
    setError('')
    setExito('')
    try {
      await catalogoService.asignarTurno({
        id_usuario: idUsuario,
        id_area: idArea,
        reemplazar_existente: true,
      })
      const mod = modulos.find((m) => m.id_area === idArea)
      setExito(
        `Módulo "${mod?.nombre || idArea}" asignado en turno activo al operador "${nombreUsuarioLabel}".`
      )
      await cargarDatos()
    } catch (err: any) {
      setError(err.message || 'No se pudo asignar el módulo al vigilante.')
    } finally {
      setAsignandoId(null)
    }
  }

  async function handleCrearUsuario(e: React.FormEvent) {
    e.preventDefault()
    setCreando(true)
    setError('')
    setExito('')

    const dto: CrearUsuarioDTO = {
      codigo_rol: codigoRol,
      nombre_usuario: nombreUsuario.trim(),
      password,
      nombres: nombres.trim(),
      apellidos: apellidos.trim(),
    }

    try {
      const creado = await usuarioService.crearUsuario(dto)
      if (codigoRol === 'VIGILANTE' && idModuloInicial) {
        try {
          await catalogoService.asignarTurno({
            id_usuario: creado.id_usuario,
            id_area: Number(idModuloInicial),
            reemplazar_existente: true,
          })
        } catch {}
      }
      setExito(`Operador "${dto.nombre_usuario}" creado exitosamente.`)
      setModalAbierto(false)
      setNombreUsuario('')
      setPassword('')
      setNombres('')
      setApellidos('')
      setCodigoRol('VIGILANTE')
      cargarDatos()
    } catch (err: any) {
      setError(err.message || 'Error al crear operador.')
    } finally {
      setCreando(false)
    }
  }

  async function handleToggleEstado(usuario: UsuarioItem) {
    try {
      await usuarioService.cambiarEstadoUsuario(usuario.id_usuario, !usuario.activo)
      setExito(`Operador "${usuario.nombre_usuario}" ${!usuario.activo ? 'activado' : 'deshabilitado'}.`)
      cargarDatos()
    } catch (err: any) {
      setError(err.message || 'No se pudo cambiar el estado del operador.')
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
        <h2 className="text-2xl font-bold text-slate-900">
          Operadores y Módulos
        </h2>

        <button
          type="button"
          onClick={() => {
            setError('')
            setModalAbierto(true)
          }}
          className="rounded-lg bg-blue-700 px-5 py-2.5 text-sm font-bold text-white shadow-sm transition hover:bg-blue-800"
        >
          + Nuevo Operador
        </button>
      </div>

      {exito && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-800 flex justify-between items-center">
          <span>{exito}</span>
          <button type="button" onClick={() => setExito('')} className="font-bold text-emerald-700">
            ×
          </button>
        </div>
      )}

      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700 flex justify-between items-center">
          <span>{error}</span>
          <button type="button" onClick={() => setError('')} className="font-bold text-red-700">
            ×
          </button>
        </div>
      )}

      {/* TABLA DE OPERADORES Y ASIGNACIÓN DE MÓDULO */}
      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-200 bg-slate-50 text-xs font-bold uppercase text-slate-500">
              <tr>
                <th className="px-6 py-4">Usuario</th>
                <th className="px-6 py-4">Nombres y Apellidos</th>
                <th className="px-6 py-4">Rol</th>
                <th className="px-6 py-4">Módulo Asignado (Turno Vigente)</th>
                <th className="px-6 py-4">Estado</th>
                <th className="px-6 py-4 text-right">Acción</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {cargando ? (
                <tr>
                  <td colSpan={6} className="p-8 text-center text-slate-400">
                    Cargando operadores y turnos…
                  </td>
                </tr>
              ) : usuarios.length === 0 ? (
                <tr>
                  <td colSpan={6} className="p-8 text-center text-slate-400">
                    No hay operadores registrados.
                  </td>
                </tr>
              ) : (
                usuarios.map((u) => {
                  const turnoActual = obtenerTurnoVigenteDeUsuario(u.id_usuario)
                  return (
                    <tr key={u.id_usuario} className="hover:bg-slate-50/80">
                      <td className="px-6 py-4 font-bold text-slate-900 font-mono">
                        {u.nombre_usuario}
                      </td>
                      <td className="px-6 py-4 text-slate-700">
                        {u.nombres} {u.apellidos}
                      </td>
                      <td className="px-6 py-4">
                        <span
                          className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${
                            u.rol === 'ADMINISTRADOR'
                              ? 'bg-purple-100 text-purple-800'
                              : u.rol === 'VIGILANTE'
                              ? 'bg-blue-100 text-blue-800'
                              : 'bg-emerald-100 text-emerald-800'
                          }`}
                        >
                          {u.rol}
                        </span>
                      </td>
                      <td className="px-6 py-4">
                        {u.rol === 'VIGILANTE' ? (
                          <div className="flex items-center gap-2">
                            <select
                              value={turnoActual?.id_area || ''}
                              disabled={!u.activo || asignandoId === u.id_usuario}
                              onChange={(e) => {
                                const val = Number(e.target.value)
                                if (val) handleAsignarModulo(u.id_usuario, val, u.nombre_usuario)
                              }}
                              className={`rounded-lg border px-2.5 py-1.5 text-xs font-bold outline-none transition ${
                                turnoActual
                                  ? 'border-blue-300 bg-blue-50 text-blue-900'
                                  : 'border-amber-300 bg-amber-50 text-amber-800'
                              }`}
                            >
                              <option value="">— Seleccionar módulo —</option>
                              {modulos.map((m) => (
                                <option key={m.id_area} value={m.id_area}>
                                  Módulo {m.nombre}
                                </option>
                              ))}
                            </select>
                            {asignandoId === u.id_usuario && (
                              <span className="text-[11px] text-blue-600 font-semibold">
                                Guardando…
                              </span>
                            )}
                          </div>
                        ) : (
                          <span className="text-xs text-slate-400">Acceso global</span>
                        )}
                      </td>
                      <td className="px-6 py-4">
                        <span
                          className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                            u.activo
                              ? 'bg-emerald-100 text-emerald-800'
                              : 'bg-slate-100 text-slate-500'
                          }`}
                        >
                          <span
                            className={`h-1.5 w-1.5 rounded-full ${
                              u.activo ? 'bg-emerald-600' : 'bg-slate-400'
                            }`}
                          />
                          {u.activo ? 'Activo' : 'Inactivo'}
                        </span>
                      </td>
                      <td className="px-6 py-4 text-right">
                        <button
                          type="button"
                          onClick={() => handleToggleEstado(u)}
                          className={`rounded-lg px-3 py-1.5 text-xs font-bold transition ${
                            u.activo
                              ? 'bg-slate-100 text-slate-700 hover:bg-red-50 hover:text-red-700'
                              : 'bg-emerald-50 text-emerald-700 hover:bg-emerald-600 hover:text-white'
                          }`}
                        >
                          {u.activo ? 'Deshabilitar' : 'Habilitar'}
                        </button>
                      </td>
                    </tr>
                  )
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* MODAL CREAR OPERADOR */}
      {modalAbierto && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4">
          <div className="w-full max-w-lg rounded-2xl bg-white p-6 shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-lg font-bold text-slate-900">Registrar Nuevo Operador</h3>
              <button
                type="button"
                onClick={() => setModalAbierto(false)}
                className="text-2xl text-slate-400 hover:text-slate-600"
              >
                ×
              </button>
            </div>

            <form onSubmit={handleCrearUsuario} className="mt-5 space-y-4">
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-bold uppercase text-slate-600">
                    Nombres
                  </label>
                  <input
                    type="text"
                    required
                    value={nombres}
                    onChange={(e) => setNombres(e.target.value)}
                    placeholder="Ej. Juan"
                    className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-blue-600"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold uppercase text-slate-600">
                    Apellidos
                  </label>
                  <input
                    type="text"
                    required
                    value={apellidos}
                    onChange={(e) => setApellidos(e.target.value)}
                    placeholder="Ej. Pérez Soto"
                    className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-blue-600"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold uppercase text-slate-600">
                  Rol de Acceso
                </label>
                <select
                  value={codigoRol}
                  onChange={(e) => setCodigoRol(e.target.value as RolUsuario)}
                  className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold outline-none focus:border-blue-600"
                >
                  <option value="VIGILANTE">VIGILANTE (Opera módulo de hospitalización asignado)</option>
                  <option value="ESTADISTICA">ESTADISTICA (Aforo y reportes agregados)</option>
                  <option value="ADMINISTRADOR">ADMINISTRADOR (Acceso total, turnos y usuarios)</option>
                </select>
              </div>

              {codigoRol === 'VIGILANTE' && (
                <div>
                  <label className="block text-xs font-bold uppercase text-slate-600">
                    Módulo de Hospitalización Inicial (Turno Activo)
                  </label>
                  <select
                    value={idModuloInicial}
                    onChange={(e) => setIdModuloInicial(e.target.value ? Number(e.target.value) : '')}
                    className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold outline-none focus:border-blue-600"
                  >
                    {modulos.map((m) => (
                      <option key={m.id_area} value={m.id_area}>
                        Módulo {m.nombre}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-bold uppercase text-slate-600">
                    Nombre de Usuario
                  </label>
                  <input
                    type="text"
                    required
                    autoComplete="off"
                    value={nombreUsuario}
                    onChange={(e) => setNombreUsuario(e.target.value.toLowerCase())}
                    placeholder="Ej. vigilante5"
                    className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono outline-none focus:border-blue-600"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold uppercase text-slate-600">
                    Contraseña
                  </label>
                  <input
                    type="password"
                    required
                    minLength={6}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Mínimo 6 caracteres"
                    className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-blue-600"
                  />
                </div>
              </div>

              <div className="mt-6 flex justify-end gap-3 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setModalAbierto(false)}
                  className="rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-600 hover:bg-slate-50"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={creando}
                  className="rounded-lg bg-blue-700 px-6 py-2.5 text-sm font-bold text-white transition hover:bg-blue-800 disabled:bg-slate-300"
                >
                  {creando ? 'Creando…' : 'Crear Operador'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  )
}
