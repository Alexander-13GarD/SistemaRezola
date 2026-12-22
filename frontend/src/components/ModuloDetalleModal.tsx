import { useCallback, useEffect, useState } from 'react'
import { useTiempoReal } from '../hooks/useTiempoReal'
import { catalogoService } from '../services/catalogo.service'
import { HospitalizacionItem } from '../types/api'
import { formatearNombrePersona } from '../utils/dni'

export type ModuloPacienteRef = {
  id_area: number
  area: string
}

type ModuloDetalleModalProps = {
  modulo: ModuloPacienteRef | null
  onCerrar: () => void
}

export default function ModuloDetalleModal({
  modulo,
  onCerrar,
}: ModuloDetalleModalProps) {
  const [pacientes, setPacientes] = useState<HospitalizacionItem[]>([])
  const [cargando, setCargando] = useState(false)
  const [error, setError] = useState('')

  const cargarPacientesModulo = useCallback(async (silencioso = false) => {
    if (!modulo) return
    if (!silencioso) {
      setCargando(true)
      setError('')
    }

    try {
      const hospData = await catalogoService.obtenerHospitalizaciones({
        id_area: modulo.id_area,
      })
      setPacientes(hospData)
    } catch (err: any) {
      if (!silencioso) {
        setError(err.message || 'No se pudo cargar los pacientes del módulo.')
      }
    } finally {
      if (!silencioso) {
        setCargando(false)
      }
    }
  }, [modulo])

  useEffect(() => {
    if (!modulo) return
    cargarPacientesModulo(false)
  }, [modulo, cargarPacientesModulo])

  useTiempoReal(() => {
    if (modulo) {
      cargarPacientesModulo(true)
    }
  })

  useEffect(() => {
    if (!modulo) return
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') onCerrar()
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [modulo, onCerrar])

  if (!modulo) return null

  return (
    <div className="fixed inset-0 z-[120] flex items-center justify-center bg-slate-950/55 p-3 sm:p-6 backdrop-blur-[1px]">
      <div
        className="fixed inset-0"
        onClick={onCerrar}
        aria-hidden="true"
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`Pacientes del módulo ${modulo.area}`}
        className="relative z-10 flex max-h-[88vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl border border-slate-200"
      >
        {/* Cabecera */}
        <div className="flex items-start justify-between gap-4 border-b border-slate-200 bg-gradient-to-r from-[#0d1f3c] to-[#1a386b] px-5 py-4 text-white sm:px-6">
          <div>
            <span className="text-[11px] font-bold uppercase tracking-widest text-sky-300">
              Módulo de Hospitalización
            </span>
            <h3 className="mt-1 text-xl font-extrabold sm:text-2xl">{modulo.area}</h3>
            <p className="mt-0.5 text-xs text-slate-300">
              <strong className="text-white">{pacientes.length}</strong> paciente
              {pacientes.length === 1 ? '' : 's'} internado
              {pacientes.length === 1 ? '' : 's'} actualmente
            </p>
          </div>

          <button
            type="button"
            onClick={onCerrar}
            aria-label="Cerrar ventana"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white/10 text-xl font-bold text-white transition hover:bg-white/20"
          >
            ×
          </button>
        </div>

        {/* Lista exclusiva de pacientes */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-3">
          {error && (
            <div className="rounded-xl border border-red-200 bg-red-50 p-3.5 text-sm text-red-700">
              {error}
            </div>
          )}

          {cargando ? (
            <div className="py-12 text-center text-sm text-slate-500">
              Cargando pacientes del módulo {modulo.area}…
            </div>
          ) : pacientes.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 py-10 text-center text-sm text-slate-500">
              No hay pacientes hospitalizados activos registrados en {modulo.area}.
            </div>
          ) : (
            pacientes.map((pac) => (
              <div
                key={pac.id_hospitalizacion}
                className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 transition hover:border-blue-200"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <p className="font-bold text-slate-900 text-sm sm:text-base">
                      {formatearNombrePersona(pac.paciente_nombres, pac.paciente_apellidos)}
                    </p>
                    <p className="mt-0.5 text-xs text-slate-600">
                      HC: <strong>{pac.numero_historia}</strong> · {pac.paciente_tipo_doc}{' '}
                      {pac.paciente_doc}
                    </p>
                  </div>

                  <span className="rounded-full bg-blue-50 border border-blue-200 px-3 py-1 text-xs font-semibold text-blue-800">
                    Cama {pac.cama_numero}
                  </span>
                </div>

                <p className="mt-2 text-xs text-slate-500">
                  Sala: <strong className="text-slate-700">{pac.sala}</strong>
                </p>
              </div>
            ))
          )}
        </div>

        {/* Pie del Modal */}
        <div className="flex items-center justify-between gap-3 border-t border-slate-200 bg-slate-50 px-5 py-3.5 sm:px-6">
          <span className="text-xs text-slate-500">
            Hospital Regional Rezola · Padrón de hospitalización
          </span>

          <button
            type="button"
            onClick={onCerrar}
            className="rounded-lg bg-slate-900 px-5 py-2 text-xs font-bold text-white transition hover:bg-slate-800"
          >
            Cerrar
          </button>
        </div>
      </div>
    </div>
  )
}
