import { useCallback, useEffect, useState } from 'react'
import { useTiempoReal } from '../../hooks/useTiempoReal'
import { accesoService } from '../../services/acceso.service'
import { catalogoService } from '../../services/catalogo.service'
import { AreaServicio, ReporteResumenResponse } from '../../types/api'
import {
  finDiaPeruIso,
  formatearFechaHoraPeru,
  formatearMinutosPermanencia,
  inicioDiaPeruIso,
  obtenerFechaYmdPeru,
} from '../../utils/date'
import { descargarReporteExcel } from '../../utils/exportarExcel'

export default function Reportes() {
  const [reporte, setReporte] = useState<ReporteResumenResponse | null>(null)
  const [areas, setAreas] = useState<AreaServicio[]>([])
  const [cargando, setCargando] = useState(true)

  // Filtros de fecha en zona horaria America/Lima (UTC-5)
  const [fechaInicio, setFechaInicio] = useState(() => {
    const d = new Date()
    d.setDate(d.getDate() - 7)
    return obtenerFechaYmdPeru(d)
  })
  const [fechaFin, setFechaFin] = useState(() => obtenerFechaYmdPeru(new Date()))
  const [idAreaFiltro, setIdAreaFiltro] = useState<number | ''>('')
  const [error, setError] = useState('')
  const [filtroRapido, setFiltroRapido] = useState<'7dias' | 'hoy' | 'mes' | 'custom'>('7dias')

  useEffect(() => {
    catalogoService
      .obtenerCatalogos()
      .then((cat) => setAreas(cat.areasServicio))
      .catch((err) => console.error(err))
  }, [])

  function aplicarFiltroRapido(tipo: 'hoy' | '7dias' | 'mes') {
    setFiltroRapido(tipo)
    const hoy = new Date()
    const hoyStr = obtenerFechaYmdPeru(hoy)
    setFechaFin(hoyStr)

    if (tipo === 'hoy') {
      setFechaInicio(hoyStr)
    } else if (tipo === '7dias') {
      const d = new Date()
      d.setDate(d.getDate() - 7)
      setFechaInicio(obtenerFechaYmdPeru(d))
    } else if (tipo === 'mes') {
      const [anio, mes] = hoyStr.split('-')
      setFechaInicio(`${anio}-${mes}-01`)
    }
  }

  const cargarReporte = useCallback(
    async (silencioso = false) => {
      if (!silencioso) {
        setCargando(true)
        setError('')
      }
      try {
        const inicioIso = inicioDiaPeruIso(fechaInicio)
        const finIso = finDiaPeruIso(fechaFin)

        const data = await accesoService.generarReportes({
          fecha_inicio: inicioIso,
          fecha_fin: finIso,
          id_area: idAreaFiltro ? Number(idAreaFiltro) : undefined,
        })
        setReporte(data)
      } catch (err: any) {
        if (!silencioso) {
          setError(err.message || 'Error al generar el reporte.')
        }
      } finally {
        if (!silencioso) {
          setCargando(false)
        }
      }
    },
    [fechaInicio, fechaFin, idAreaFiltro]
  )

  useEffect(() => {
    cargarReporte(false)
  }, [cargarReporte])

  useTiempoReal(() => cargarReporte(true))

  const areaSeleccionadaNombre =
    idAreaFiltro !== ''
      ? areas.find((a) => Number(a.id_area) === Number(idAreaFiltro))?.nombre || 'Área seleccionada'
      : 'Todas las áreas hospitalarias'

  function handleExportarExcel() {
    if (!reporte) return
    descargarReporteExcel({
      reporte,
      fechaInicio,
      fechaFin,
      areaNombre: areaSeleccionadaNombre,
    })
  }

  const maxIngresosArea =
    reporte?.estadisticas_por_area.reduce((max, item) => Math.max(max, item.ingresos), 0) || 1

  const tasaCierre =
    reporte && reporte.totales.total_ingresos > 0
      ? Math.round(
          (reporte.totales.total_salidas_registradas / reporte.totales.total_ingresos) * 100
        )
      : 100

  return (
    <div className="space-y-5 print:space-y-4">
      {/* ENCABEZADO EXCLUSIVO PARA IMPRESIÓN (SOLO DATOS DEL REPORTE) */}
      <div className="hidden print:block border-b-2 border-[#0d1f3c] pb-3">
        <div className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <img
              src="/logo-sistema.png"
              alt="Logo Control de Accesos Rezola"
              className="h-12 w-12 shrink-0 object-contain"
            />
            <div>
              <p className="text-[11px] font-bold uppercase tracking-widest text-blue-800">
                Hospital Regional Rezola · Cañete
              </p>
              <h1 className="mt-0.5 text-xl font-black text-slate-900">
                Reporte Estadístico de Accesos
              </h1>
            </div>
          </div>
          <div className="text-right text-[11px] text-slate-600">
            <p>
              <strong>Período:</strong> {fechaInicio} al {fechaFin}
            </p>
            <p>
              <strong>Área:</strong> {areaSeleccionadaNombre}
            </p>
            <p>
              <strong>Emitido:</strong> {new Date().toLocaleString('es-PE')}
            </p>
          </div>
        </div>
      </div>

      {/* CABECERA INTERACTIVA (OCULTA AL IMPRIMIR) */}
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center print:hidden">
        <h2 className="text-2xl font-black text-slate-900 tracking-tight">
          Reportes y Estadísticas
        </h2>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleExportarExcel}
            disabled={!reporte || cargando}
            className="flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-xs font-bold text-slate-700 shadow-xs hover:bg-slate-50 transition active:scale-95 disabled:opacity-50"
            title="Descargar reporte en formato Excel (.xlsx)"
          >
            <svg className="w-4 h-4 text-emerald-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 10v6m0 0l-3-3m3 3l3-3m2 8H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
            </svg>
            Exportar Excel
          </button>

          <button
            type="button"
            onClick={() => window.print()}
            disabled={!reporte || cargando}
            className="flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-xs font-bold text-slate-700 shadow-xs hover:bg-slate-50 transition active:scale-95 disabled:opacity-50"
            title="Imprimir o guardar en PDF"
          >
            <svg className="w-4 h-4 text-blue-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M17 17h2a2 2 0 002-2v-4a2 2 0 00-2-2H5a2 2 0 00-2 2v4a2 2 0 002 2h2m2 4h6a2 2 0 002-2v-4a2 2 0 00-2-2H9a2 2 0 00-2 2v4a2 2 0 002 2zm8-12V5a2 2 0 00-2-2H9a2 2 0 00-2 2v4h10z" />
            </svg>
            Imprimir
          </button>

          <button
            type="button"
            onClick={() => cargarReporte(false)}
            disabled={cargando}
            className="flex items-center gap-1.5 rounded-xl bg-blue-700 px-5 py-2.5 text-xs font-bold text-white shadow-sm hover:bg-blue-800 transition active:scale-95 disabled:opacity-75"
          >
            {cargando ? 'Actualizando…' : 'Actualizar'}
          </button>
        </div>
      </div>

      {/* FILTROS RÁPIDOS Y PERSONALIZADOS (OCULTOS AL IMPRIMIR) */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm space-y-4 print:hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3">
          <div className="flex items-center gap-1.5 text-xs font-bold text-slate-500 uppercase tracking-wider">
            <span>Filtro Rápido:</span>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => aplicarFiltroRapido('hoy')}
                className={`rounded-lg px-3 py-1 text-xs font-bold transition ${
                  filtroRapido === 'hoy'
                    ? 'bg-blue-600 text-white'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                }`}
              >
                Hoy
              </button>
              <button
                type="button"
                onClick={() => aplicarFiltroRapido('7dias')}
                className={`rounded-lg px-3 py-1 text-xs font-bold transition ${
                  filtroRapido === '7dias'
                    ? 'bg-blue-600 text-white'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                }`}
              >
                Últimos 7 días
              </button>
              <button
                type="button"
                onClick={() => aplicarFiltroRapido('mes')}
                className={`rounded-lg px-3 py-1 text-xs font-bold transition ${
                  filtroRapido === 'mes'
                    ? 'bg-blue-600 text-white'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                }`}
              >
                Este Mes
              </button>
            </div>
          </div>

          <span className="text-xs text-slate-400">
            {fechaInicio} al {fechaFin}
          </span>
        </div>

        <div className="grid gap-4 sm:grid-cols-3">
          <div>
            <label className="block text-xs font-bold uppercase tracking-wider text-slate-500">
              Fecha Desde
            </label>
            <input
              type="date"
              value={fechaInicio}
              onChange={(e) => {
                setFiltroRapido('custom')
                setFechaInicio(e.target.value)
              }}
              className="mt-1.5 w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm font-semibold outline-none focus:border-blue-600 focus:ring-1 focus:ring-blue-100"
            />
          </div>

          <div>
            <label className="block text-xs font-bold uppercase tracking-wider text-slate-500">
              Fecha Hasta
            </label>
            <input
              type="date"
              value={fechaFin}
              onChange={(e) => {
                setFiltroRapido('custom')
                setFechaFin(e.target.value)
              }}
              className="mt-1.5 w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm font-semibold outline-none focus:border-blue-600 focus:ring-1 focus:ring-blue-100"
            />
          </div>

          <div>
            <label className="block text-xs font-bold uppercase tracking-wider text-slate-500">
              Área de Servicio
            </label>
            <select
              value={idAreaFiltro}
              onChange={(e) => setIdAreaFiltro(e.target.value ? Number(e.target.value) : '')}
              className="mt-1.5 w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm font-semibold outline-none focus:border-blue-600 focus:ring-1 focus:ring-blue-100"
            >
              <option value="">Todas las áreas hospitalarias</option>
              {areas.map((a) => (
                <option key={a.id_area} value={a.id_area}>
                  {a.nombre}
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700 print:hidden">
          {error}
        </div>
      )}

      {/* RESULTADOS DEL REPORTE */}
      {cargando ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-12 text-center text-slate-400">
          <div className="inline-block h-8 w-8 animate-spin rounded-full border-4 border-solid border-blue-600 border-r-transparent mb-3" />
          <p className="text-sm font-bold text-slate-600">Calculando métricas estadísticas…</p>
        </div>
      ) : reporte ? (
        <div className="space-y-5 print:space-y-4">
          {/* TARJETAS KPI DE RESUMEN */}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 print:grid-cols-4 print:gap-3 print:break-inside-avoid">
            <div className="rounded-2xl border border-blue-100 bg-gradient-to-br from-white to-blue-50/50 p-4 sm:p-5 shadow-sm print:shadow-none print:rounded-xl print:p-3.5">
              <span className="text-[11px] font-bold uppercase tracking-wider text-blue-800">
                Ingresos Totales
              </span>
              <p className="mt-2 text-3xl font-black text-slate-900 print:text-2xl">
                {reporte.totales.total_ingresos}
              </p>
            </div>

            <div className="rounded-2xl border border-emerald-100 bg-gradient-to-br from-white to-emerald-50/50 p-4 sm:p-5 shadow-sm print:shadow-none print:rounded-xl print:p-3.5">
              <span className="text-[11px] font-bold uppercase tracking-wider text-emerald-800">
                Salidas Cerradas
              </span>
              <p className="mt-2 text-3xl font-black text-slate-900 print:text-2xl">
                {reporte.totales.total_salidas_registradas}
              </p>
            </div>

            <div className="rounded-2xl border border-amber-100 bg-gradient-to-br from-white to-amber-50/50 p-4 sm:p-5 shadow-sm print:shadow-none print:rounded-xl print:p-3.5">
              <span className="text-[11px] font-bold uppercase tracking-wider text-amber-800">
                Accesos Abiertos
              </span>
              <p className="mt-2 text-3xl font-black text-slate-900 print:text-2xl">
                {reporte.totales.accesos_actualmente_abiertos}
              </p>
            </div>

            <div className="rounded-2xl border border-purple-100 bg-gradient-to-br from-white to-purple-50/50 p-4 sm:p-5 shadow-sm print:shadow-none print:rounded-xl print:p-3.5">
              <span className="text-[11px] font-bold uppercase tracking-wider text-purple-800">
                Tasa de Cierre
              </span>
              <p className="mt-2 text-3xl font-black text-slate-900 print:text-2xl">
                {tasaCierre}%
              </p>
            </div>
          </div>

          {/* GRÁFICO VISUAL DE AFLUENCIA POR ÁREA */}
          <div className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 shadow-sm space-y-4 print:shadow-none print:rounded-xl print:p-4 print:break-inside-avoid">
            <h3 className="font-extrabold text-slate-900 text-base">
              Distribución por Servicio
            </h3>

            {reporte.estadisticas_por_area.length === 0 ? (
              <p className="text-center text-xs text-slate-400 py-6">
                Sin datos de visitantes en el período seleccionado.
              </p>
            ) : (
              <div className="space-y-3 pt-1">
                {reporte.estadisticas_por_area.map((ea) => {
                  const pct = Math.round((ea.ingresos / maxIngresosArea) * 100)
                  return (
                    <div key={ea.id_area} className="space-y-1">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-bold text-slate-800">{ea.area}</span>
                        <div className="flex items-center gap-3">
                          <span className="text-slate-500">
                            Permanencia:{' '}
                            <strong className="text-slate-700">
                              {formatearMinutosPermanencia(
                                ea.promedio_minutos ? Math.round(ea.promedio_minutos) : null
                              )}
                            </strong>
                          </span>
                          <span className="font-black text-blue-700 bg-blue-50 px-2 py-0.5 rounded-md">
                            {ea.ingresos} {ea.ingresos === 1 ? 'visita' : 'visitas'}
                          </span>
                        </div>
                      </div>
                      <div className="h-2.5 w-full rounded-full bg-slate-100 overflow-hidden">
                        <div
                          className="h-full rounded-full bg-gradient-to-r from-blue-500 to-indigo-600 transition-all duration-700"
                          style={{ width: `${ea.ingresos > 0 ? Math.max(5, pct) : 0}%` }}
                        />
                      </div>
                    </div>
                  )
                })}
              </div>
            )}
          </div>

          {/* TABLA DETALLADA DE TIEMPOS POR ÁREA (NO SE CORTA AL IMPRIMIR) */}
          <div className="rounded-2xl border border-slate-200 bg-white shadow-sm overflow-hidden print:shadow-none print:rounded-xl print:break-inside-avoid">
            <div className="border-b border-slate-100 px-5 py-4 print:py-3">
              <h3 className="font-extrabold text-slate-900 text-base">
                Detalle y Promedios por Área
              </h3>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-200 bg-slate-50 text-xs font-bold uppercase tracking-wider text-slate-500">
                  <tr>
                    <th className="px-5 py-3">Área de Servicio</th>
                    <th className="px-5 py-3">Total Visitantes</th>
                    <th className="px-5 py-3">Permanencia Promedio</th>
                    <th className="px-5 py-3">Impacto en el Total</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {reporte.estadisticas_por_area.length === 0 ? (
                    <tr>
                      <td colSpan={4} className="p-8 text-center text-slate-400">
                        No se registraron accesos para el período seleccionado.
                      </td>
                    </tr>
                  ) : (
                    reporte.estadisticas_por_area.map((ea) => {
                      const share =
                        reporte.totales.total_ingresos > 0
                          ? Math.round((ea.ingresos / reporte.totales.total_ingresos) * 100)
                          : 0
                      return (
                        <tr key={ea.id_area} className="hover:bg-slate-50/80 transition">
                          <td className="px-5 py-3.5 font-bold text-slate-900">{ea.area}</td>
                          <td className="px-5 py-3.5 font-black text-blue-700">{ea.ingresos}</td>
                          <td className="px-5 py-3.5 text-slate-600">
                            {formatearMinutosPermanencia(
                              ea.promedio_minutos ? Math.round(ea.promedio_minutos) : null
                            )}
                          </td>
                          <td className="px-5 py-3.5">
                            <span className="inline-flex rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-bold text-slate-700">
                              {share}%
                            </span>
                          </td>
                        </tr>
                      )
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* PERÍODO AUDITADO */}
          <div className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-xs text-slate-500 flex flex-wrap items-center justify-between gap-2 print:break-inside-avoid">
            <span>
              Período: {formatearFechaHoraPeru(reporte.periodo.inicio_utc)} —{' '}
              {formatearFechaHoraPeru(reporte.periodo.fin_utc)}
            </span>
            <span className="font-semibold text-slate-600">Hospital Regional Rezola</span>
          </div>
        </div>
      ) : null}
    </div>
  )
}
