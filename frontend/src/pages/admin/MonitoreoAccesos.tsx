import { useCallback, useEffect, useState } from 'react'
import { useTiempoReal } from '../../hooks/useTiempoReal'
import { accesoService } from '../../services/acceso.service'
import {
  AforoAreaItem,
  ConfigHorarioVisitas,
  PresenteItem,
  UsuarioSesion,
} from '../../types/api'
import { formatearHoraPeru, formatearMinutosPermanencia } from '../../utils/date'
import { formatearNombrePersona } from '../../utils/dni'

export default function MonitoreoAccesos({
  usuario,
}: {
  usuario?: UsuarioSesion | null
}) {
  const esAdmin = usuario?.rol === 'ADMINISTRADOR'

  const [aforos, setAforos] = useState<AforoAreaItem[]>([])
  const [presentes, setPresentes] = useState<PresenteItem[]>([])
  const [totalPresentes, setTotalPresentes] = useState(0)
  const [idAreaFiltro, setIdAreaFiltro] = useState<number | ''>('')
  const [cargando, setCargando] = useState(true)
  const [busqueda, setBusqueda] = useState('')
  const [mensaje, setMensaje] = useState<{ tipo: 'ok' | 'err'; texto: string } | null>(null)

  // Configuración de horario límite (impuesta exclusivamente por ADMINISTRADOR)
  const [horario, setHorario] = useState<ConfigHorarioVisitas | null>(null)
  const [horaFinInput, setHoraFinInput] = useState('18:00')
  const [cierreAutoInput, setCierreAutoInput] = useState(true)
  const [guardandoHorario, setGuardandoHorario] = useState(false)

  // Modal de cierre masivo (exclusivo ADMINISTRADOR)
  const [modalCierreMasivo, setModalCierreMasivo] = useState(false)
  const [motivoMasivo, setMotivoMasivo] = useState(
    'Cierre administrativo de visitas activas fuera o al finalizar el horario de atención.'
  )
  const [sustentoMasivo, setSustentoMasivo] = useState('Disposición de Administración Central')
  const [procesandoMasivo, setProcesandoMasivo] = useState(false)

  // Modal de regularización individual (exclusivo ADMINISTRADOR)
  const [itemRegularizar, setItemRegularizar] = useState<PresenteItem | null>(null)
  const [tipoReg, setTipoReg] = useState<'CERRAR_SALIDA_OMITIDA' | 'ANULAR_ENTRADA'>(
    'CERRAR_SALIDA_OMITIDA'
  )
  const [motivoReg, setMotivoReg] = useState('')
  const [sustentoReg, setSustentoReg] = useState('')
  const [procesandoReg, setProcesandoReg] = useState(false)

  const cargarMonitoreo = useCallback(
    async (silencioso = false) => {
      if (!silencioso) setCargando(true)
      try {
        const [aforoData, presData, horarioData] = await Promise.all([
          accesoService.consultarAforo(),
          accesoService.listarPresentes({
            limite: 100,
            busqueda: busqueda.trim() || undefined,
            id_area: idAreaFiltro ? Number(idAreaFiltro) : undefined,
          }),
          accesoService.obtenerHorarioVisitas(),
        ])
        setAforos(aforoData || [])
        setPresentes(presData.data || [])
        setTotalPresentes(presData.total || 0)
        setHorario(horarioData)
        if (!silencioso && horarioData) {
          setHoraFinInput(horarioData.hora_fin_visitas)
          setCierreAutoInput(horarioData.cierre_automatico_activo)
        }
      } catch (err) {
        console.error('Error cargando visitantes activos:', err)
      } finally {
        if (!silencioso) setCargando(false)
      }
    },
    [busqueda, idAreaFiltro]
  )

  useEffect(() => {
    cargarMonitoreo(false)
  }, [cargarMonitoreo])

  useTiempoReal(() => cargarMonitoreo(true))

  async function handleGuardarHorario(e: React.FormEvent) {
    e.preventDefault()
    if (!esAdmin) return
    setGuardandoHorario(true)
    setMensaje(null)
    try {
      const actualizado = await accesoService.actualizarHorarioVisitas({
        hora_fin_visitas: horaFinInput,
        cierre_automatico_activo: cierreAutoInput,
      })
      setHorario(actualizado)
      setMensaje({
        tipo: 'ok',
        texto: `Horario límite actualizado a ${actualizado.hora_fin_visitas} (Hora Perú). Cierre automático: ${
          actualizado.cierre_automatico_activo ? 'Activado' : 'Desactivado'
        }.`,
      })
      cargarMonitoreo(true)
    } catch (err: any) {
      setMensaje({
        tipo: 'err',
        texto: err.message || 'No se pudo actualizar el horario límite de visitas.',
      })
    } finally {
      setGuardandoHorario(false)
    }
  }

  async function handleConfirmarCierreMasivo(e: React.FormEvent) {
    e.preventDefault()
    if (!esAdmin) return
    if (motivoMasivo.trim().length < 15) {
      setMensaje({
        tipo: 'err',
        texto: 'El motivo del cierre masivo debe tener al menos 15 caracteres.',
      })
      return
    }
    setProcesandoMasivo(true)
    setMensaje(null)
    try {
      const res = await accesoService.cerrarVisitasMasivo({
        id_area: idAreaFiltro ? Number(idAreaFiltro) : undefined,
        motivo: motivoMasivo.trim(),
        sustento: sustentoMasivo.trim(),
      })
      setModalCierreMasivo(false)
      setMensaje({
        tipo: 'ok',
        texto:
          res.cerradas > 0
            ? `Se cerraron automáticamente ${res.cerradas} visita(s) activa(s).`
            : 'No había visitas activas pendientes de cierre en la selección.',
      })
      cargarMonitoreo(true)
    } catch (err: any) {
      setMensaje({
        tipo: 'err',
        texto: err.message || 'No se pudo ejecutar el cierre masivo.',
      })
    } finally {
      setProcesandoMasivo(false)
    }
  }

  async function handleConfirmarRegularizacion(e: React.FormEvent) {
    e.preventDefault()
    if (!esAdmin || !itemRegularizar) return
    if (motivoReg.trim().length < 15) {
      setMensaje({
        tipo: 'err',
        texto: 'El motivo de regularización debe tener al menos 15 caracteres.',
      })
      return
    }
    setProcesandoReg(true)
    setMensaje(null)
    try {
      await accesoService.regularizarAcceso(itemRegularizar.id_acceso, {
        tipo: tipoReg,
        motivo: motivoReg.trim(),
        sustento: sustentoReg.trim(),
      })
      setMensaje({
        tipo: 'ok',
        texto: `Visita de ${formatearNombrePersona(
          itemRegularizar.nombres,
          itemRegularizar.apellidos
        )} regularizada correctamente.`,
      })
      setItemRegularizar(null)
      setMotivoReg('')
      setSustentoReg('')
      cargarMonitoreo(true)
    } catch (err: any) {
      setMensaje({
        tipo: 'err',
        texto: err.message || 'No se pudo regularizar el acceso.',
      })
    } finally {
      setProcesandoReg(false)
    }
  }

  const areaSeleccionadaNombre =
    idAreaFiltro !== ''
      ? aforos.find((a) => Number(a.id_area) === Number(idAreaFiltro))?.area || ''
      : ''

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
        <h2 className="text-2xl font-bold text-slate-900">Visitantes Activos</h2>

        <button
          type="button"
          onClick={() => cargarMonitoreo(false)}
          className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50 self-start sm:self-auto"
        >
          ↻ Actualizar
        </button>
      </div>

      {mensaje && (
        <div
          className={`rounded-xl border p-4 text-sm flex items-center justify-between gap-3 ${
            mensaje.tipo === 'ok'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
              : 'border-red-200 bg-red-50 text-red-700'
          }`}
        >
          <span>{mensaje.texto}</span>
          <button type="button" onClick={() => setMensaje(null)} className="font-bold text-lg">
            ×
          </button>
        </div>
      )}

      {/* PANEL EXCLUSIVO DE ADMINISTRADOR: HORARIO LÍMITE Y CIERRE MASIVO */}
      {esAdmin && (
        <div className="rounded-2xl border border-blue-200 bg-white p-5 shadow-sm">
          <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
            <form
              onSubmit={handleGuardarHorario}
              className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-end flex-1"
            >
              <div>
                <p className="text-xs font-bold uppercase tracking-wider text-blue-700">
                  Horario límite y cierre automático
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-3 w-full pt-1">
                <div>
                  <label className="block text-[11px] font-bold uppercase text-slate-500">
                    Hora límite (Perú)
                  </label>
                  <input
                    type="time"
                    required
                    value={horaFinInput}
                    onChange={(e) => setHoraFinInput(e.target.value)}
                    className="mt-1 rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-sm font-bold text-slate-900 outline-none focus:border-blue-600 focus:bg-white"
                  />
                </div>

                <label className="mt-4 inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={cierreAutoInput}
                    onChange={(e) => setCierreAutoInput(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-300 text-blue-700 focus:ring-blue-600"
                  />
                  Cierre automático activo
                </label>

                <button
                  type="submit"
                  disabled={guardandoHorario}
                  className="mt-4 rounded-xl bg-blue-700 px-4 py-2 text-xs font-bold text-white transition hover:bg-blue-800 disabled:opacity-50"
                >
                  {guardandoHorario ? 'Guardando…' : 'Guardar horario'}
                </button>

                {horario && (
                  <span
                    className={`mt-4 inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[11px] font-bold ${
                      horario.fuera_de_horario
                        ? 'bg-amber-100 text-amber-800'
                        : 'bg-emerald-100 text-emerald-800'
                    }`}
                  >
                    Hora Perú: {horario.hora_peru_actual} ·{' '}
                    {horario.fuera_de_horario ? 'Fuera de horario' : 'Dentro de horario'}
                  </span>
                )}
              </div>
            </form>

            <div className="border-t border-slate-100 pt-3 lg:border-t-0 lg:border-l lg:pl-5 lg:pt-0 shrink-0">
              <p className="text-[11px] font-bold uppercase text-slate-500 mb-1.5">
                Cierre Manual / Fuera de Horario
              </p>
              <button
                type="button"
                disabled={totalPresentes === 0}
                onClick={() => setModalCierreMasivo(true)}
                className="w-full sm:w-auto rounded-xl bg-red-600 px-4 py-2.5 text-xs font-bold text-white shadow-xs transition hover:bg-red-700 disabled:cursor-not-allowed disabled:bg-slate-300"
              >
                Cerrar {areaSeleccionadaNombre ? `visitas de ${areaSeleccionadaNombre}` : 'todas las visitas activas'} ({totalPresentes})
              </button>
            </div>
          </div>
        </div>
      )}

      {/* FILTRO POR ÁREA / MÓDULO */}
      <div className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:flex-row sm:items-center sm:justify-between">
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
            Todas las áreas ({aforos.reduce((acc, a) => acc + (a.visitantes_dentro || 0), 0)})
          </button>
          {aforos.map((a) => {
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
                {a.area} ({a.visitantes_dentro})
              </button>
            )
          })}
        </div>

        <div className="flex gap-2">
          <input
            type="text"
            value={busqueda}
            onChange={(e) => setBusqueda(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && cargarMonitoreo(false)}
            placeholder="Buscar visitante por DNI o nombre…"
            className="w-full sm:w-64 rounded-xl border border-slate-300 bg-slate-50 px-3.5 py-2 text-xs outline-none focus:border-blue-600 focus:bg-white"
          />
          <button
            type="button"
            onClick={() => cargarMonitoreo(false)}
            className="rounded-xl bg-blue-700 px-3.5 py-2 text-xs font-bold text-white hover:bg-blue-800 shrink-0"
          >
            Buscar
          </button>
        </div>
      </div>

      {/* LISTA DE VISITANTES ACTIVOS */}
      <div className="rounded-2xl border border-slate-200 bg-white shadow-sm overflow-hidden">
        <div className="border-b border-slate-200 px-5 py-3.5 flex items-center justify-between gap-2 bg-slate-50/70">
          <h3 className="font-bold text-slate-900">
            {areaSeleccionadaNombre
              ? `Visitantes en ${areaSeleccionadaNombre}`
              : 'Todos los Visitantes Activos'}
          </h3>
          <span className="rounded-full bg-blue-100 px-3 py-1 text-xs font-bold text-blue-800">
            {totalPresentes}
          </span>
        </div>

        {/* Vista móvil */}
        <div className="divide-y divide-slate-100 sm:hidden">
          {cargando ? (
            <p className="p-8 text-center text-xs text-slate-400">Cargando visitantes…</p>
          ) : presentes.length === 0 ? (
            <p className="p-8 text-center text-xs text-slate-400">
              No hay visitantes activos en el área seleccionada.
            </p>
          ) : (
            presentes.map((p) => (
              <div key={p.id_acceso} className="p-4 space-y-2.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-bold text-slate-900 truncate">
                      {formatearNombrePersona(p.nombres, p.apellidos)}
                    </p>
                    <p className="text-xs font-mono text-blue-700">
                      {p.tipo_documento} {p.numero_documento}
                    </p>
                    {p.paciente_visitado && (
                      <p className="mt-0.5 text-xs text-slate-600 truncate">
                        Paciente: <strong>{formatearNombrePersona(p.paciente_visitado)}</strong>
                      </p>
                    )}
                  </div>
                  <span className="shrink-0 rounded-full bg-blue-50 px-2.5 py-0.5 text-[11px] font-bold text-blue-800">
                    {p.area}
                  </span>
                </div>

                <div className="flex items-center justify-between text-xs text-slate-500">
                  <span>Ingreso: {formatearHoraPeru(p.entrada_utc)}</span>
                  <span className="font-semibold text-slate-700">
                    {formatearMinutosPermanencia(p.minutos_dentro)}
                  </span>
                </div>

                {esAdmin && (
                  <button
                    type="button"
                    onClick={() => {
                      setItemRegularizar(p)
                      setTipoReg('CERRAR_SALIDA_OMITIDA')
                      setMotivoReg('El visitante se retiró del módulo sin registrar su salida.')
                      setSustentoReg('Verificación de cierre de turno')
                    }}
                    className="w-full rounded-xl border border-amber-300 bg-amber-50 py-2 text-xs font-bold text-amber-900 hover:bg-amber-100"
                  >
                    Cerrar / Regularizar visita
                  </button>
                )}
              </div>
            ))
          )}
        </div>

        {/* Vista escritorio */}
        <div className="hidden sm:block overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-200 bg-slate-50 text-xs font-bold uppercase text-slate-500">
              <tr>
                <th className="px-5 py-3.5">Visitante</th>
                <th className="px-5 py-3.5">Documento</th>
                <th className="px-5 py-3.5">Área / Módulo</th>
                <th className="px-5 py-3.5">Método</th>
                <th className="px-5 py-3.5">Hora Ingreso (Perú)</th>
                <th className="px-5 py-3.5">Tiempo Dentro</th>
                {esAdmin && <th className="px-5 py-3.5 text-right">Acción Admin</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {cargando ? (
                <tr>
                  <td colSpan={esAdmin ? 7 : 6} className="p-8 text-center text-slate-400">
                    Cargando visitantes activos…
                  </td>
                </tr>
              ) : presentes.length === 0 ? (
                <tr>
                  <td colSpan={esAdmin ? 7 : 6} className="p-8 text-center text-slate-400">
                    No hay visitantes activos en el hospital para el filtro seleccionado.
                  </td>
                </tr>
              ) : (
                presentes.map((p) => (
                  <tr key={p.id_acceso} className="hover:bg-slate-50/80">
                    <td className="px-5 py-3.5 font-semibold text-slate-900">
                      {formatearNombrePersona(p.nombres, p.apellidos)}
                      {p.paciente_visitado && (
                        <p className="text-xs font-normal text-amber-700">
                          Paciente: {formatearNombrePersona(p.paciente_visitado)}
                        </p>
                      )}
                    </td>
                    <td className="px-5 py-3.5 font-mono text-slate-600">
                      {p.tipo_documento} {p.numero_documento}
                    </td>
                    <td className="px-5 py-3.5 font-semibold text-blue-900">{p.area}</td>
                    <td className="px-5 py-3.5 text-xs font-mono text-slate-600">
                      {p.metodo_entrada}
                    </td>
                    <td className="px-5 py-3.5 text-slate-600">
                      {formatearHoraPeru(p.entrada_utc)}
                    </td>
                    <td className="px-5 py-3.5 font-semibold text-slate-800">
                      {formatearMinutosPermanencia(p.minutos_dentro)}
                    </td>
                    {esAdmin && (
                      <td className="px-5 py-3.5 text-right">
                        <button
                          type="button"
                          onClick={() => {
                            setItemRegularizar(p)
                            setTipoReg('CERRAR_SALIDA_OMITIDA')
                            setMotivoReg('El visitante se retiró del módulo sin registrar su salida.')
                            setSustentoReg('Verificación de cierre de turno')
                          }}
                          className="rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-1 text-xs font-bold text-amber-900 hover:bg-amber-100"
                        >
                          Cerrar / Regularizar
                        </button>
                      </td>
                    )}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* MODAL DE CIERRE MASIVO (SOLO ADMINISTRADOR) */}
      {esAdmin && modalCierreMasivo && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4">
          <div className="w-full max-w-lg rounded-2xl bg-white p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h3 className="text-lg font-bold text-slate-900">
                  Cierre Masivo de Visitas Activas
                </h3>
                <p className="text-xs text-slate-500">
                  Se cerrarán{' '}
                  <strong>
                    {totalPresentes} visita{totalPresentes === 1 ? '' : 's'}
                  </strong>{' '}
                  {areaSeleccionadaNombre
                    ? `en el módulo ${areaSeleccionadaNombre}`
                    : 'en todos los módulos del hospital'}
                  .
                </p>
              </div>
              <button
                type="button"
                onClick={() => setModalCierreMasivo(false)}
                className="text-2xl text-slate-400 hover:text-slate-600"
              >
                ×
              </button>
            </div>

            <form onSubmit={handleConfirmarCierreMasivo} className="space-y-4">
              <div>
                <label className="block text-xs font-bold uppercase text-slate-600">
                  Motivo (mínimo 15 caracteres)
                </label>
                <textarea
                  required
                  minLength={15}
                  rows={2}
                  value={motivoMasivo}
                  onChange={(e) => setMotivoMasivo(e.target.value)}
                  className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-blue-600"
                />
              </div>

              <div>
                <label className="block text-xs font-bold uppercase text-slate-600">
                  Sustento / Referencia
                </label>
                <input
                  type="text"
                  required
                  value={sustentoMasivo}
                  onChange={(e) => setSustentoMasivo(e.target.value)}
                  className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-blue-600"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setModalCierreMasivo(false)}
                  className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-600"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={procesandoMasivo}
                  className="rounded-lg bg-red-600 px-5 py-2 text-xs font-bold text-white hover:bg-red-700 disabled:opacity-50"
                >
                  {procesandoMasivo ? 'Cerrando visitas…' : 'Confirmar cierre masivo'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL DE REGULARIZACIÓN INDIVIDUAL (SOLO ADMINISTRADOR) */}
      {esAdmin && itemRegularizar && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4">
          <div className="w-full max-w-lg rounded-2xl bg-white p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h3 className="text-lg font-bold text-slate-900">
                  Regularizar Visita Abierta
                </h3>
                <p className="text-xs text-slate-500">
                  Visitante:{' '}
                  <strong>
                    {formatearNombrePersona(itemRegularizar.nombres, itemRegularizar.apellidos)}
                  </strong>{' '}
                  ({itemRegularizar.tipo_documento} {itemRegularizar.numero_documento})
                </p>
              </div>
              <button
                type="button"
                onClick={() => setItemRegularizar(null)}
                className="text-2xl text-slate-400 hover:text-slate-600"
              >
                ×
              </button>
            </div>

            <form onSubmit={handleConfirmarRegularizacion} className="space-y-4">
              <div>
                <label className="block text-xs font-bold uppercase text-slate-600">
                  Tipo de Acción
                </label>
                <select
                  value={tipoReg}
                  onChange={(e) => setTipoReg(e.target.value as any)}
                  className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold outline-none focus:border-blue-600"
                >
                  <option value="CERRAR_SALIDA_OMITIDA">
                    Cerrar visita (registrar salida administrativa)
                  </option>
                  <option value="ANULAR_ENTRADA">
                    Anular entrada registrada por error
                  </option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-bold uppercase text-slate-600">
                  Motivo (mínimo 15 caracteres)
                </label>
                <textarea
                  required
                  minLength={15}
                  rows={2}
                  value={motivoReg}
                  onChange={(e) => setMotivoReg(e.target.value)}
                  className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-blue-600"
                />
              </div>

              <div>
                <label className="block text-xs font-bold uppercase text-slate-600">
                  Sustento / Referencia
                </label>
                <input
                  type="text"
                  required
                  value={sustentoReg}
                  onChange={(e) => setSustentoReg(e.target.value)}
                  placeholder="Ej. Parte de relevo de vigilancia"
                  className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-blue-600"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setItemRegularizar(null)}
                  className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-600"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={procesandoReg}
                  className="rounded-lg bg-amber-600 px-5 py-2 text-xs font-bold text-white hover:bg-amber-700 disabled:opacity-50"
                >
                  {procesandoReg ? 'Procesando…' : 'Confirmar cierre'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  )
}
