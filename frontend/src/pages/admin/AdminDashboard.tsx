import { useCallback, useEffect, useState } from 'react'
import { useTiempoReal } from '../../hooks/useTiempoReal'
import { accesoService } from '../../services/acceso.service'
import { AforoAreaItem, UsuarioSesion } from '../../types/api'

export default function AdminDashboard({
  usuario: _usuario,
}: {
  usuario?: UsuarioSesion | null
}) {
  const [aforos, setAforos] = useState<AforoAreaItem[]>([])
  const [totalPacientes, setTotalPacientes] = useState(0)
  const [totalVisitantes, setTotalVisitantes] = useState(0)
  const [cargando, setCargando] = useState(true)

  const cargarMetricas = useCallback(async (silencioso = false) => {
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
      console.error('Error cargando métricas de dashboard:', err)
    } finally {
      if (!silencioso) setCargando(false)
    }
  }, [])

  useEffect(() => {
    cargarMetricas(false)
  }, [cargarMetricas])

  useTiempoReal(() => cargarMetricas(true))

  return (
    <div className="space-y-5">
      {/* RESUMEN CONSOLIDADO (SOLO LECTURA) */}
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 shadow-sm">
          <p className="text-xs font-bold uppercase tracking-wider text-slate-400">
            Pacientes Internados
          </p>
          <div className="mt-3 flex items-baseline gap-2.5">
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
          <div className="mt-3 flex items-baseline gap-2.5">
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

      {/* RESUMEN POR MÓDULO / ÁREA (NO INTERACTIVO) */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 shadow-sm">
        <div className="mb-4 border-b border-slate-100 pb-3.5">
          <h3 className="font-bold text-slate-900">Resumen por Módulo</h3>
        </div>

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {aforos.map((area) => (
            <div
              key={area.id_area}
              className={`rounded-xl border p-4 ${area.estado_aforo === 'COMPLETO'
                ? 'border-red-200 bg-red-50/40'
                : area.estado_aforo === 'ALERTA'
                  ? 'border-amber-200 bg-amber-50/40'
                  : 'border-slate-200 bg-slate-50/60'
                }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-bold text-slate-900">{area.area}</span>
                <span
                  className={`rounded-full px-2 py-0.5 text-[10px] font-extrabold uppercase ${area.estado_aforo === 'COMPLETO'
                    ? 'bg-red-200 text-red-800'
                    : area.estado_aforo === 'ALERTA'
                      ? 'bg-amber-200 text-amber-800'
                      : 'bg-emerald-100 text-emerald-800'
                    }`}
                >
                  {area.estado_aforo}
                </span>
              </div>

              <div className="mt-4 grid grid-cols-2 gap-2">
                <div className="rounded-lg bg-white border border-slate-200/80 p-2.5">
                  <p className="text-[10px] font-bold uppercase tracking-wide text-slate-400">
                    Pacientes
                  </p>
                  <p className="mt-1 text-xl font-extrabold text-blue-900">
                    {area.pacientes_internados ?? 0}
                  </p>
                </div>
                <div className="rounded-lg bg-white border border-slate-200/80 p-2.5">
                  <p className="text-[10px] font-bold uppercase tracking-wide text-slate-400">
                    Visitantes
                  </p>
                  <p className="mt-1 text-xl font-extrabold text-slate-900">
                    {area.visitantes_dentro}
                  </p>
                </div>
              </div>

              {area.limite_visitantes && (
                <div className="mt-3">
                  <div className="flex items-center justify-between text-[11px] text-slate-500 mb-1">
                    <span>Aforo visitantes</span>
                    <span className="font-semibold text-slate-700">
                      {area.visitantes_dentro} / {area.limite_visitantes}
                    </span>
                  </div>
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-200">
                    <div
                      className={`h-full rounded-full transition-all duration-500 ${area.estado_aforo === 'COMPLETO'
                        ? 'bg-red-600'
                        : area.estado_aforo === 'ALERTA'
                          ? 'bg-amber-500'
                          : 'bg-emerald-500'
                        }`}
                      style={{
                        width: `${Math.min(100, area.porcentaje_ocupacion || 0)}%`,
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
