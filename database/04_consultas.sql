-- Selecciona RezV2 en el desplegable de SSMS. Estas consultas son de lectura.
SET NOCOUNT ON;

-- Las cuatro áreas y su aforo. NULL significa límite pendiente de configuración.
SELECT a.id_area, a.nombre, a.limite_visitantes, COUNT(r.id_acceso) AS visitantes_dentro
FROM dbo.AreaServicio AS a
LEFT JOIN dbo.RegistroAcceso AS r
    ON r.id_area = a.id_area AND r.salida_utc IS NULL AND r.anulado = 0
WHERE a.activo = 1
GROUP BY a.id_area, a.nombre, a.limite_visitantes;

SELECT * FROM dbo.vw_VisitasPresentes ORDER BY entrada_utc, id_acceso;

-- Turnos por área. Se muestran nombres de cuentas y horas UTC.
SELECT t.id_turno, u.nombre_usuario, a.nombre AS area, t.inicio_utc, t.fin_utc, t.cerrado
FROM dbo.TurnoOperativo AS t
JOIN dbo.Usuario AS u ON u.id_usuario = t.id_usuario
LEFT JOIN dbo.AreaServicio AS a ON a.id_area = t.id_area
ORDER BY t.inicio_utc DESC;

-- Internamientos que necesitan revisar su ubicación antes de admitir nuevas visitas.
SELECT h.id_hospitalizacion, h.id_area_actual, c.id_area AS area_cama,
       c.activo AS cama_activa
FROM dbo.Hospitalizacion AS h
LEFT JOIN dbo.MovimientoCama AS m
    ON m.id_hospitalizacion = h.id_hospitalizacion AND m.hasta_utc IS NULL
LEFT JOIN dbo.Cama AS c ON c.id_cama = m.id_cama
WHERE h.salida_utc IS NULL
  AND NOT EXISTS (SELECT 1 FROM dbo.vw_InternamientosVisita AS v
                   WHERE v.id_hospitalizacion = h.id_hospitalizacion);

-- Visitas abiertas de un paciente que recibió el alta o cambió de área.
SELECT r.id_acceso, r.id_hospitalizacion, r.id_area AS area_de_entrada,
       v.id_area AS area_actual, h.salida_utc AS alta_paciente
FROM dbo.RegistroAcceso AS r
LEFT JOIN dbo.Hospitalizacion AS h ON h.id_hospitalizacion = r.id_hospitalizacion
LEFT JOIN dbo.vw_InternamientosVisita AS v ON v.id_hospitalizacion = r.id_hospitalizacion
WHERE r.salida_utc IS NULL AND r.anulado = 0
  AND (v.id_hospitalizacion IS NULL OR v.id_area <> r.id_area);

-- La duración queda vacía si la hora real de salida es desconocida o la entrada fue anulada.
SELECT id_acceso, id_hospitalizacion, entrada_utc, salida_utc, anulado, salida_hora_conocida,
       CASE WHEN anulado = 0 AND salida_hora_conocida = 1 AND salida_utc IS NOT NULL
            THEN DATEDIFF(SECOND, entrada_utc, salida_utc) END AS duracion_segundos
FROM dbo.RegistroAcceso ORDER BY id_acceso DESC;

SELECT a.nombre, COUNT(r.id_acceso) AS ingresos,
       AVG(CASE WHEN r.salida_utc IS NOT NULL AND r.salida_hora_conocida = 1
                THEN CONVERT(DECIMAL(18,2), DATEDIFF(SECOND, r.entrada_utc, r.salida_utc)) END)
           AS promedio_segundos
FROM dbo.AreaServicio AS a
LEFT JOIN dbo.RegistroAcceso AS r ON r.id_area = a.id_area AND r.anulado = 0
GROUP BY a.id_area, a.nombre;
