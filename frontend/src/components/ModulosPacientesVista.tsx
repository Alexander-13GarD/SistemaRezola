import { useCallback, useEffect, useState } from 'react'
import { useTiempoReal } from '../hooks/useTiempoReal'
import { catalogoService } from '../services/catalogo.service'
import { AreaServicio, HospitalizacionItem } from '../types/api'
import { formatearNombrePersona } from '../utils/dni'
import ModuloDetalleModal, { ModuloPacienteRef } from './ModuloDetalleModal'

export default function ModulosPacientesVista({
  areaInicialId,
}: {
  areaInicialId?: number | null
}) {
  const [areas, setAreas] = useState<AreaServicio[]>([])
  const [pacientes, setPacientes] = useState<HospitalizacionItem[]>([])
  const [idAreaFiltro, setIdAreaFiltro] = useState<number | 'TODOS'>(areaInicialId || 'TODOS')
  const [busquedaNombres, setBusquedaNombres] = useState('')
  const [busquedaApellidos, setBusquedaApellidos] = useState('')
  const [busquedaDni, setBusquedaDni] = useState('')
  const [busquedaHistoria, setBusquedaHistoria] = useState('')
  const [busquedaCama, setBusquedaCama] = useState('')
  const [moduloModal, setModuloModal] = useState<ModuloPacienteRef | null>(null)
  const [cargando, setCargando] = useState(true)

  const cargarTodo = useCallback(async (silencioso = false) => {
    if (!silencioso) setCargando(true)
    try {
      const [catalogosData, hospData] = await Promise.all([
        catalogoService.obtenerCatalogos(),
        catalogoService.obtenerHospitalizaciones({ todos: true }),
      ])
      setAreas(catalogosData.areasServicio || [])
      setPacientes(hospData || [])
    } catch (err) {
      console.error('Error cargando módulos y pacientes:', err)
    } finally {
      if (!silencioso) setCargando(false)
    }
  }, [])

  useEffect(() => {
    cargarTodo(false)
  }, [cargarTodo])

  useTiempoReal(() => cargarTodo(true))

  const hayFiltroTexto = Boolean(
    busquedaNombres.trim() ||
      busquedaApellidos.trim() ||
      busquedaDni.trim() ||
      busquedaHistoria.trim() ||
      busquedaCama.trim()
  )

  const pacientesFiltrados = pacientes.filter((p) => {
    if (idAreaFiltro !== 'TODOS' && Number(p.id_area) !== Number(idAreaFiltro)) return false
    const qNom = busquedaNombres.trim().toLowerCase()
    const qApe = busquedaApellidos.trim().toLowerCase()
    const qDni = busquedaDni.trim().toLowerCase()
    const qHc = busquedaHistoria.trim().toLowerCase()
    const qCama = busquedaCama.trim().toLowerCase()

    if (qNom && !p.paciente_nombres.toLowerCase().includes(qNom)) return false
    if (qApe && !p.paciente_apellidos.toLowerCase().includes(qApe)) return false
    if (qDni && !p.paciente_doc.toLowerCase().includes(qDni)) return false
    if (qHc && !p.numero_historia.toLowerCase().includes(qHc)) return false
    if (
      qCama &&
      !`${p.sala} ${p.cama_numero}`.toLowerCase().includes(qCama)
    ) {
      return false
    }
    return true
  })

  return (
    <div className="space-y-6">
      <ModuloDetalleModal modulo={moduloModal} onCerrar={() => setModuloModal(null)} />

      {/* ENCABEZADO EXCLUSIVO DE PACIENTES */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-2xl font-bold text-slate-900">
          Pacientes por Módulo
        </h2>

        <button
          type="button"
          onClick={() => cargarTodo(false)}
          className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-bold text-slate-700 transition hover:bg-slate-50 shadow-2xs"
        >
          ↻ Actualizar
        </button>
      </div>

      {/* TARJETAS DE LOS MÓDULOS (SOLO CONTEO DE PACIENTES) */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {areas.map((area) => {
          const cantPac = pacientes.filter((p) => Number(p.id_area) === Number(area.id_area)).length
          const activo = idAreaFiltro === area.id_area

          return (
            <div
              key={area.id_area}
              className={`rounded-2xl border p-4 transition shadow-xs ${
                activo
                  ? 'border-blue-600 bg-blue-50/70 ring-2 ring-blue-100'
                  : 'border-slate-200 bg-white hover:border-blue-300'
              }`}
            >
              <button
                type="button"
                onClick={() => setIdAreaFiltro(activo ? 'TODOS' : area.id_area)}
                className="w-full text-left"
              >
                <p className="text-base font-extrabold text-slate-900">{area.nombre}</p>
                <div className="mt-2 flex items-baseline gap-1.5">
                  <span className="text-2xl font-extrabold text-blue-900">{cantPac}</span>
                  <span className="text-xs font-medium text-slate-500">
                    paciente{cantPac === 1 ? '' : 's'} internado{cantPac === 1 ? '' : 's'}
                  </span>
                </div>
              </button>

              <div className="mt-3.5 flex items-center justify-between gap-2 border-t border-slate-100 pt-3">
                <button
                  type="button"
                  onClick={() => setIdAreaFiltro(activo ? 'TODOS' : area.id_area)}
                  className={`text-xs font-semibold transition ${
                    activo ? 'text-blue-700' : 'text-slate-500 hover:text-blue-700'
                  }`}
                >
                  {activo ? '✓ Filtrado' : 'Filtrar lista'}
                </button>
                <button
                  type="button"
                  onClick={() => setModuloModal({ id_area: area.id_area, area: area.nombre })}
                  className="inline-flex items-center justify-center rounded-full border border-slate-200 bg-white px-3.5 py-1 text-xs font-semibold text-slate-700 shadow-2xs transition hover:border-blue-600 hover:bg-blue-700 hover:text-white active:scale-95"
                >
                  Abrir
                </button>
              </div>
            </div>
          )
        })}
      </div>

      {/* BARRA DE FILTROS Y BUSCADORES POR CAMPO */}
      <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs space-y-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setIdAreaFiltro('TODOS')}
              className={`rounded-full px-3.5 py-1.5 text-xs font-bold transition ${
                idAreaFiltro === 'TODOS'
                  ? 'bg-blue-700 text-white shadow-2xs'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
            >
              Todos ({pacientes.length})
            </button>
            {areas.map((area) => {
              const activo = idAreaFiltro === area.id_area
              return (
                <button
                  key={area.id_area}
                  type="button"
                  onClick={() => setIdAreaFiltro(activo ? 'TODOS' : area.id_area)}
                  className={`rounded-full px-3.5 py-1.5 text-xs font-semibold transition ${
                    activo
                      ? 'bg-blue-700 text-white shadow-2xs'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                  }`}
                >
                  {area.nombre}
                </button>
              )
            })}
          </div>

          {hayFiltroTexto && (
            <button
              type="button"
              onClick={() => {
                setBusquedaNombres('')
                setBusquedaApellidos('')
                setBusquedaDni('')
                setBusquedaHistoria('')
                setBusquedaCama('')
              }}
              className="text-xs font-semibold text-slate-500 hover:text-blue-700 transition"
            >
              Limpiar búsqueda
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-5 border-t border-slate-100 pt-3">
          <div>
            <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500">
              Nombres
            </label>
            <input
              type="text"
              value={busquedaNombres}
              onChange={(e) => setBusquedaNombres(e.target.value)}
              placeholder="Ej. Rosa María"
              className="mt-1 h-9 w-full rounded-xl border border-slate-300 bg-slate-50 px-3 text-xs outline-none focus:border-blue-600 focus:bg-white"
            />
          </div>

          <div>
            <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500">
              Apellidos
            </label>
            <input
              type="text"
              value={busquedaApellidos}
              onChange={(e) => setBusquedaApellidos(e.target.value)}
              placeholder="Ej. Sánchez"
              className="mt-1 h-9 w-full rounded-xl border border-slate-300 bg-slate-50 px-3 text-xs outline-none focus:border-blue-600 focus:bg-white"
            />
          </div>

          <div>
            <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500">
              DNI / Documento
            </label>
            <input
              type="text"
              value={busquedaDni}
              onChange={(e) => setBusquedaDni(e.target.value)}
              placeholder="Ej. 15482910"
              className="mt-1 h-9 w-full rounded-xl border border-slate-300 bg-slate-50 px-3 text-xs font-mono outline-none focus:border-blue-600 focus:bg-white"
            />
          </div>

          <div>
            <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500">
              Historia Clínica
            </label>
            <input
              type="text"
              value={busquedaHistoria}
              onChange={(e) => setBusquedaHistoria(e.target.value)}
              placeholder="Ej. HC-2026-0101"
              className="mt-1 h-9 w-full rounded-xl border border-slate-300 bg-slate-50 px-3 text-xs font-mono outline-none focus:border-blue-600 focus:bg-white"
            />
          </div>

          <div>
            <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500">
              Sala / Cama
            </label>
            <input
              type="text"
              value={busquedaCama}
              onChange={(e) => setBusquedaCama(e.target.value)}
              placeholder="Ej. M-101"
              className="mt-1 h-9 w-full rounded-xl border border-slate-300 bg-slate-50 px-3 text-xs outline-none focus:border-blue-600 focus:bg-white"
            />
          </div>
        </div>
      </div>

      {/* LISTA EXCLUSIVA DE PACIENTES INTERNADOS */}
      {cargando ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-12 text-center text-sm text-slate-500">
          Cargando pacientes internados…
        </div>
      ) : (
        <div className="rounded-2xl border border-slate-200 bg-white shadow-sm overflow-hidden">
          <div className="border-b border-slate-100 bg-slate-50/80 px-5 py-3.5 flex items-center justify-between gap-2">
            <h3 className="font-bold text-slate-900">Pacientes Internados</h3>
            <span className="rounded-full bg-blue-100 px-3 py-1 text-xs font-bold text-blue-800 shrink-0">
              {pacientesFiltrados.length}
            </span>
          </div>

          <div className="divide-y divide-slate-100 max-h-[620px] overflow-y-auto">
            {pacientesFiltrados.length === 0 ? (
              <p className="p-8 text-center text-sm text-slate-500">
                No hay pacientes hospitalizados que coincidan con el filtro seleccionado.
              </p>
            ) : (
              pacientesFiltrados.map((pac) => (
                <div key={pac.id_hospitalizacion} className="p-4 hover:bg-slate-50/70 transition">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="font-bold text-slate-900">
                          {formatearNombrePersona(pac.paciente_nombres, pac.paciente_apellidos)}
                        </p>
                        <span className="rounded-full bg-blue-50 border border-blue-200 px-2.5 py-0.5 text-[10px] font-bold text-blue-800">
                          {pac.area_nombre}
                        </span>
                      </div>
                      <p className="mt-1 text-xs text-slate-500">
                        HC: <strong className="text-slate-700">{pac.numero_historia}</strong> ·{' '}
                        {pac.paciente_tipo_doc} {pac.paciente_doc}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className="rounded-lg bg-slate-100 px-2.5 py-1 font-semibold text-slate-700">
                        Sala {pac.sala}
                      </span>
                      <span className="rounded-lg bg-slate-900 px-2.5 py-1 font-semibold text-white">
                        Cama {pac.cama_numero}
                      </span>
                    </div>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  )
}
