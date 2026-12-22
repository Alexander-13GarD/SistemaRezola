import sql from 'mssql';
import { getPool } from '../config/db';
import { emitirEventoTiempoReal } from './realtime.service';
import {
  EntradaResponse,
  RegistrarEntradaDTO,
  RegistrarSalidaDTO,
  RegularizarAccesoDTO,
  SalidaResponse
} from '../types/acceso';

/**
 * Mapea códigos de error nativos de SQL Server (lanzados por THROW en los SP
 * de RezV2 o por índices únicos) a mensajes comprensibles para el usuario con su código HTTP.
 */
export const mapearErrorSqlServer = (error: any): Error => {
  const errNum = error.number;
  let status = 400;
  let mensaje = error.message;

  switch (errNum) {
    case 52010:
      status = 400;
      mensaje = 'Método de entrada inválido. Debe ser LECTORA, CAMARA o MANUAL.';
      break;
    case 52011:
    case 52021:
      status = 403;
      mensaje = 'El operador no cuenta con el rol de VIGILANTE activo para registrar accesos.';
      break;
    case 52012:
    case 52210:
      status = 404;
      mensaje = 'La persona indicada no existe en el sistema. Debe registrarla primero.';
      break;
    case 52013:
    case 52022:
      status = 400;
      mensaje = 'El punto de acceso no existe o se encuentra inactivo.';
      break;
    case 52014:
      status = 400;
      mensaje = 'El motivo de ingreso debe ser visita a paciente hospitalizado (VISITA_HOSP).';
      break;
    case 52015:
      status = 400;
      mensaje = 'Debe seleccionar obligatoriamente al paciente hospitalizado que recibirá la visita.';
      break;
    case 52016:
      status = 400;
      mensaje = 'El internamiento del paciente seleccionado no se encuentra activo.';
      break;
    case 52017:
      status = 400;
      mensaje = 'El paciente no pertenece al módulo de hospitalización de su turno actual o su ubicación presenta discrepancia.';
      break;
    case 52018:
      status = 409;
      mensaje = 'Cupo del paciente agotado. El paciente ya tiene el número máximo de visitantes simultáneos permitidos.';
      break;
    case 52019:
      status = 400;
      mensaje = 'El área de servicio seleccionada no existe o se encuentra inactiva.';
      break;
    case 52020:
      status = 409;
      mensaje = 'Aforo del área agotado. El área de destino ha alcanzado su límite de visitantes simultáneos.';
      break;
    case 52023:
      status = 400;
      mensaje = 'No se encontró ninguna entrada activa para esta persona. No es posible registrar salida sin entrada.';
      break;
    case 52024:
    case 52212:
      status = 403;
      mensaje = 'El vigilante no tiene un turno vigente asignado a uno de los 4 módulos de hospitalización.';
      break;
    case 52025:
      status = 403;
      mensaje = 'El módulo enviado no coincide con el módulo asignado al turno vigente del vigilante.';
      break;
    case 52026:
    case 52209:
      status = 400;
      mensaje = 'El visitante y el paciente hospitalizado deben ser personas distintas.';
      break;
    case 52027:
    case 2601:
    case 2627:
      status = 409;
      mensaje = 'La persona ya tiene un acceso abierto sin salida registrada. Debe marcar su salida antes de volver a ingresar.';
      break;
    case 52028:
      status = 400;
      mensaje = 'La hora de salida es anterior a la entrada. Verifique el reloj del servidor.';
      break;
    case 52030:
    case 52202:
      status = 503;
      mensaje = 'La operación se encuentra ocupada procesando otro movimiento concurrente. Por favor reintente.';
      break;
    case 52031:
      status = 409;
      mensaje = 'Conflicto de idempotencia: La clave de solicitud ya fue utilizada con datos diferentes.';
      break;
    case 52032:
      status = 409;
      mensaje = 'La solicitud previa aún está pendiente o expiró. Consulte el estado antes de reintentar.';
      break;
    case 52040:
    case 52201:
      status = 403;
      mensaje = 'Esta operación requiere una cuenta de ADMINISTRADOR activa.';
      break;
    case 52041:
      status = 400;
      mensaje = 'Tipo de regularización inválido. Use CERRAR_SALIDA_OMITIDA o ANULAR_ENTRADA.';
      break;
    case 52042:
      status = 400;
      mensaje = 'Debe escribir un motivo detallado (mínimo 15 caracteres) y el documento o referencia de sustento.';
      break;
    case 52043:
      status = 400;
      mensaje = 'La anulación de entrada no admite una hora declarada de salida.';
      break;
    case 52044:
      status = 404;
      mensaje = 'La visita indicada no existe o ya se encuentra cerrada.';
      break;
    case 52045:
      status = 400;
      mensaje = 'La hora declarada de salida debe encontrarse entre la hora de entrada y el instante actual.';
      break;
    case 52200:
      status = 400;
      mensaje = 'El fin del turno debe ser posterior a la hora de inicio.';
      break;
    case 52203:
      status = 400;
      mensaje = 'El operador seleccionado para el turno debe tener el rol de VIGILANTE activo.';
      break;
    case 52204:
      status = 400;
      mensaje = 'El módulo debe ser uno de los cuatro servicios habilitados (Medicina, Pediatría, Obstetricia o Cirugía).';
      break;
    case 52205:
      status = 409;
      mensaje = 'Superposición de turno: El vigilante o el módulo ya tienen un turno activo en ese horario.';
      break;
    case 52206:
      status = 400;
      mensaje = 'Debe indicar el motivo para cerrar el turno.';
      break;
    case 52207:
      status = 404;
      mensaje = 'El turno indicado no existe o ya se encuentra cerrado.';
      break;
    case 52208:
      status = 400;
      mensaje = 'Indique el parentesco, el sustento y el estado del vínculo familiar.';
      break;
    case 52211:
      status = 404;
      mensaje = 'El paciente indicado no se encuentra registrado.';
      break;
    case 52213:
      status = 400;
      mensaje = 'Escriba un nombre o apellido para buscar pacientes.';
      break;
    default:
      status = 500;
      mensaje = 'Ocurrió un error al procesar el acceso en la base de datos.';
      break;
  }

  const appError: any = new Error(mensaje);
  appError.statusCode = status;
  return appError;
};

/**
 * Ejecuta el procedimiento almacenado dbo.usp_RegistrarEntrada (Esquema RezV2).
 * El servidor resuelve el módulo desde el TurnoOperativo vigente del vigilante autenticado
 * y aplica el motivo VISITA_HOSP.
 */
export const registrarEntrada = async (
  dto: RegistrarEntradaDTO,
  id_usuario_autenticado: number
): Promise<EntradaResponse> => {
  const pool = await getPool();

  try {
    const request = pool.request();
    request.input('IdPersona', sql.BigInt, dto.id_persona);
    request.input('IdArea', sql.Int, dto.id_area || null);
    request.input('IdMotivo', sql.Int, dto.id_motivo || null);
    request.input('IdPunto', sql.Int, dto.id_punto || null);
    request.input('IdUsuario', sql.Int, id_usuario_autenticado);
    request.input('Metodo', sql.VarChar(10), dto.metodo);
    request.input('IdHospitalizacion', sql.BigInt, dto.id_hospitalizacion);
    request.input('ClaveSolicitud', sql.UniqueIdentifier, dto.clave_solicitud || null);

    const result = await request.execute('dbo.usp_RegistrarEntrada');
    const registro = result.recordset[0];

    const respuesta: EntradaResponse = {
      id_acceso: registro.id_acceso,
      entrada_utc: new Date(registro.entrada_utc).toISOString(),
      id_hospitalizacion: registro.id_hospitalizacion,
      id_area: registro.id_area
    };
    emitirEventoTiempoReal('visita_entrada', { id_area: respuesta.id_area, id_acceso: respuesta.id_acceso });
    return respuesta;
  } catch (error: any) {
    throw mapearErrorSqlServer(error);
  }
};

/**
 * Ejecuta el procedimiento almacenado dbo.usp_RegistrarSalida (Esquema RezV2).
 * Completa el registro abierto en el módulo del turno del vigilante y calcula la permanencia.
 */
export const registrarSalida = async (
  dto: RegistrarSalidaDTO,
  id_usuario_autenticado: number
): Promise<SalidaResponse> => {
  const pool = await getPool();

  try {
    const request = pool.request();
    request.input('IdPersona', sql.BigInt, dto.id_persona);
    request.input('IdPunto', sql.Int, dto.id_punto || null);
    request.input('IdUsuario', sql.Int, id_usuario_autenticado);
    request.input('ClaveSolicitud', sql.UniqueIdentifier, dto.clave_solicitud || null);

    const result = await request.execute('dbo.usp_RegistrarSalida');
    const registro = result.recordset[0];

    const respuesta: SalidaResponse = {
      id_acceso: registro.id_acceso,
      entrada_utc: new Date(registro.entrada_utc).toISOString(),
      salida_utc: new Date(registro.salida_utc).toISOString(),
      salida_hora_conocida: registro.salida_hora_conocida !== undefined ? !!registro.salida_hora_conocida : true,
      segundos: registro.segundos,
      minutos_aproximados: Math.round(Number(registro.minutos_aproximados || 0))
    };
    emitirEventoTiempoReal('visita_salida', { id_acceso: respuesta.id_acceso });
    return respuesta;
  } catch (error: any) {
    throw mapearErrorSqlServer(error);
  }
};

/**
 * Ejecuta el procedimiento almacenado dbo.usp_RegularizarAcceso (Solo ADMINISTRADOR).
 * Permite cerrar una salida omitida (CERRAR_SALIDA_OMITIDA) o anular una entrada errónea (ANULAR_ENTRADA).
 */
export const regularizarAcceso = async (
  id_acceso: number,
  dto: RegularizarAccesoDTO,
  id_usuario_admin: number
) => {
  const pool = await getPool();

  try {
    const request = pool.request();
    request.input('IdUsuario', sql.Int, id_usuario_admin);
    request.input('IdAcceso', sql.BigInt, id_acceso);
    request.input('Tipo', sql.VarChar(30), dto.tipo);
    request.input('Motivo', sql.NVarChar(500), dto.motivo.trim());
    request.input('Sustento', sql.NVarChar(200), dto.sustento.trim());
    request.input(
      'FechaDeclaradaUtc',
      sql.DateTime2(3),
      dto.fecha_declarada_utc ? new Date(dto.fecha_declarada_utc) : null
    );
    request.input('ClaveSolicitud', sql.UniqueIdentifier, dto.clave_solicitud || null);

    const result = await request.execute('dbo.usp_RegularizarAcceso');
    const reg = result.recordset[0];

    const respuesta = {
      id_acceso: reg.id_acceso,
      entrada_utc: new Date(reg.entrada_utc).toISOString(),
      salida_utc: reg.salida_utc ? new Date(reg.salida_utc).toISOString() : null,
      salida_hora_conocida: !!reg.salida_hora_conocida,
      anulado: !!reg.anulado
    };
    emitirEventoTiempoReal('visita_regularizada', { id_acceso: respuesta.id_acceso });
    return respuesta;
  } catch (error: any) {
    throw mapearErrorSqlServer(error);
  }
};
