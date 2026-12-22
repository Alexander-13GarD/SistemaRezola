import { ReporteResumenResponse } from '../types/api';
import { formatearMinutosPermanencia } from './date';

// Tabla CRC-32 estándar (IEEE 802.3) para empaquetado ZIP válido de archivos .xlsx
const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    crc = CRC_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function escaparXml(texto: string): string {
  return texto
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function crearZip(entradas: Array<{ nombre: string; contenido: string }>): Uint8Array {
  const encoder = new TextEncoder();
  const ahora = new Date();
  const dosTime =
    ((ahora.getHours() & 0x1f) << 11) |
    ((ahora.getMinutes() & 0x3f) << 5) |
    ((ahora.getSeconds() >> 1) & 0x1f);
  const dosDate =
    (((Math.max(1980, ahora.getFullYear()) - 1980) & 0x7f) << 9) |
    (((ahora.getMonth() + 1) & 0x0f) << 5) |
    (ahora.getDate() & 0x1f);

  const locales: Uint8Array[] = [];
  const centrales: Uint8Array[] = [];
  let offset = 0;

  for (const entrada of entradas) {
    const nameBytes = encoder.encode(entrada.nombre);
    const dataBytes = encoder.encode(entrada.contenido);
    const crc = crc32(dataBytes);
    const size = dataBytes.length;

    // Local File Header (30 bytes + filename + data)
    const local = new Uint8Array(30 + nameBytes.length + size);
    const lv = new DataView(local.buffer);
    lv.setUint32(0, 0x04034b50, true); // Signature
    lv.setUint16(4, 20, true); // Version needed (2.0)
    lv.setUint16(6, 0x0800, true); // UTF-8 flag
    lv.setUint16(8, 0, true); // Method: STORE
    lv.setUint16(10, dosTime, true);
    lv.setUint16(12, dosDate, true);
    lv.setUint32(14, crc, true);
    lv.setUint32(18, size, true);
    lv.setUint32(22, size, true);
    lv.setUint16(26, nameBytes.length, true);
    lv.setUint16(28, 0, true);
    local.set(nameBytes, 30);
    local.set(dataBytes, 30 + nameBytes.length);
    locales.push(local);

    // Central Directory Header (46 bytes + filename)
    const central = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(central.buffer);
    cv.setUint32(0, 0x02014b50, true); // Signature
    cv.setUint16(4, 20, true); // Version made by
    cv.setUint16(6, 20, true); // Version needed
    cv.setUint16(8, 0x0800, true); // UTF-8 flag
    cv.setUint16(10, 0, true); // Method: STORE
    cv.setUint16(12, dosTime, true);
    cv.setUint16(14, dosDate, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, size, true);
    cv.setUint32(24, size, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint16(30, 0, true);
    cv.setUint16(32, 0, true);
    cv.setUint16(34, 0, true);
    cv.setUint16(36, 0, true);
    cv.setUint32(38, 0, true);
    cv.setUint32(42, offset, true);
    central.set(nameBytes, 46);
    centrales.push(central);

    offset += local.length;
  }

  const centralSize = centrales.reduce((sum, arr) => sum + arr.length, 0);

  // End of Central Directory Record (22 bytes)
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(4, 0, true);
  ev.setUint16(6, 0, true);
  ev.setUint16(8, entradas.length, true);
  ev.setUint16(10, entradas.length, true);
  ev.setUint32(12, centralSize, true);
  ev.setUint32(16, offset, true);
  ev.setUint16(20, 0, true);

  const totalLen = offset + centralSize + eocd.length;
  const resultado = new Uint8Array(totalLen);
  let pos = 0;
  for (const part of locales) {
    resultado.set(part, pos);
    pos += part.length;
  }
  for (const part of centrales) {
    resultado.set(part, pos);
    pos += part.length;
  }
  resultado.set(eocd, pos);
  return resultado;
}

function celdaTexto(ref: string, valor: string, estilo: number): string {
  return `<c r="${ref}" t="inlineStr" s="${estilo}"><is><t>${escaparXml(valor)}</t></is></c>`;
}

function celdaNumero(ref: string, valor: number, estilo: number): string {
  return `<c r="${ref}" t="n" s="${estilo}"><v>${valor}</v></c>`;
}

/**
 * Construye los bytes de un libro Excel nativo (.xlsx) con plantilla institucional estilizada
 * (encabezado azul marino, bordes, anchos de columna, porcentajes y sin alertas de pérdida de datos).
 */
export function construirReporteExcelXlsx(params: {
  reporte: ReporteResumenResponse;
  fechaInicio: string;
  fechaFin: string;
  areaNombre: string;
}): Uint8Array {
  const { reporte, fechaInicio, fechaFin, areaNombre } = params;
  const generado = new Date().toLocaleString('es-PE', {
    dateStyle: 'short',
    timeStyle: 'short',
  });

  const tasaCierre =
    reporte.totales.total_ingresos > 0
      ? reporte.totales.total_salidas_registradas / reporte.totales.total_ingresos
      : 1;

  const filas: string[] = [];

  // Fila 1: Título principal (A1:E1)
  filas.push(
    `<row r="1" ht="30" customHeight="1">${celdaTexto(
      'A1',
      'HOSPITAL REGIONAL REZOLA — REPORTE ESTADÍSTICO DE ACCESOS',
      1
    )}<c r="B1" s="1"/><c r="C1" s="1"/><c r="D1" s="1"/><c r="E1" s="1"/></row>`
  );

  // Fila 2: Subtítulo con período y filtros (A2:E2)
  filas.push(
    `<row r="2" ht="22" customHeight="1">${celdaTexto(
      'A2',
      `Período: ${fechaInicio} al ${fechaFin}  |  Área: ${areaNombre}  |  Emitido: ${generado}`,
      2
    )}<c r="B2" s="2"/><c r="C2" s="2"/><c r="D2" s="2"/><c r="E2" s="2"/></row>`
  );

  // Fila 3: Separador
  filas.push('<row r="3" ht="10" customHeight="1"/>');

  // Fila 4: Sección Resumen General (A4:E4)
  filas.push(
    `<row r="4" ht="24" customHeight="1">${celdaTexto(
      'A4',
      'RESUMEN GENERAL DEL PERÍODO',
      3
    )}<c r="B4" s="3"/><c r="C4" s="3"/><c r="D4" s="3"/><c r="E4" s="3"/></row>`
  );

  // Fila 5: Encabezado de Resumen
  filas.push(
    `<row r="5" ht="22" customHeight="1">${celdaTexto('A5', 'Indicador', 4)}${celdaTexto(
      'B5',
      'Valor',
      5
    )}${celdaTexto('C5', 'Detalle', 4)}<c r="D5" s="4"/><c r="E5" s="4"/></row>`
  );

  // Filas 6-9: KPIs
  filas.push(
    `<row r="6" ht="20" customHeight="1">${celdaTexto('A6', 'Ingresos Totales', 6)}${celdaNumero(
      'B6',
      reporte.totales.total_ingresos,
      7
    )}${celdaTexto('C6', 'Total de visitas registradas en el período', 6)}<c r="D6" s="6"/><c r="E6" s="6"/></row>`
  );
  filas.push(
    `<row r="7" ht="20" customHeight="1">${celdaTexto('A7', 'Salidas Cerradas', 8)}${celdaNumero(
      'B7',
      reporte.totales.total_salidas_registradas,
      9
    )}${celdaTexto('C7', 'Visitas finalizadas con hora de salida', 8)}<c r="D7" s="8"/><c r="E7" s="8"/></row>`
  );
  filas.push(
    `<row r="8" ht="20" customHeight="1">${celdaTexto('A8', 'Accesos Abiertos', 6)}${celdaNumero(
      'B8',
      reporte.totales.accesos_actualmente_abiertos,
      7
    )}${celdaTexto('C8', 'Visitantes aún dentro del hospital', 6)}<c r="D8" s="6"/><c r="E8" s="6"/></row>`
  );
  filas.push(
    `<row r="9" ht="20" customHeight="1">${celdaTexto('A9', 'Tasa de Cierre', 8)}${celdaNumero(
      'B9',
      Number(tasaCierre.toFixed(4)),
      10
    )}${celdaTexto('C9', 'Porcentaje de ingresos con salida registrada', 8)}<c r="D9" s="8"/><c r="E9" s="8"/></row>`
  );

  // Fila 10: Separador
  filas.push('<row r="10" ht="12" customHeight="1"/>');

  // Fila 11: Sección Distribución por Área
  filas.push(
    `<row r="11" ht="24" customHeight="1">${celdaTexto(
      'A11',
      'DETALLE Y PERMANENCIA POR ÁREA HOSPITALARIA',
      3
    )}<c r="B11" s="3"/><c r="C11" s="3"/><c r="D11" s="3"/><c r="E11" s="3"/></row>`
  );

  // Fila 12: Encabezados de tabla por área
  filas.push(
    `<row r="12" ht="24" customHeight="1">${celdaTexto('A12', 'Área de Servicio', 4)}${celdaTexto(
      'B12',
      'Total Visitantes',
      5
    )}${celdaTexto('C12', 'Permanencia Promedio', 5)}${celdaTexto(
      'D12',
      'Promedio (min)',
      5
    )}${celdaTexto('E12', 'Impacto en el Total', 5)}</row>`
  );

  let filaActual = 13;
  let totalVisitantesTabla = 0;

  reporte.estadisticas_por_area.forEach((ea, idx) => {
    const zebra = idx % 2 === 1;
    const stTxt = zebra ? 8 : 6;
    const stNum = zebra ? 9 : 7;
    const stPct = zebra ? 10 : 11;
    const stCenter = zebra ? 13 : 12;

    const minRedondeado = ea.promedio_minutos ? Math.round(ea.promedio_minutos) : 0;
    const permanenciaTxt = formatearMinutosPermanencia(
      ea.promedio_minutos ? minRedondeado : null
    );
    const share =
      reporte.totales.total_ingresos > 0 ? ea.ingresos / reporte.totales.total_ingresos : 0;

    totalVisitantesTabla += ea.ingresos;

    filas.push(
      `<row r="${filaActual}" ht="20" customHeight="1">${celdaTexto(
        `A${filaActual}`,
        ea.area,
        stTxt
      )}${celdaNumero(`B${filaActual}`, ea.ingresos, stNum)}${celdaTexto(
        `C${filaActual}`,
        permanenciaTxt,
        stCenter
      )}${celdaNumero(`D${filaActual}`, minRedondeado, stNum)}${celdaNumero(
        `E${filaActual}`,
        Number(share.toFixed(4)),
        stPct
      )}</row>`
    );
    filaActual++;
  });

  // Fila Total
  const shareTotal = reporte.totales.total_ingresos > 0 ? totalVisitantesTabla / reporte.totales.total_ingresos : 0;
  filas.push(
    `<row r="${filaActual}" ht="22" customHeight="1">${celdaTexto(
      `A${filaActual}`,
      'TOTAL',
      14
    )}${celdaNumero(`B${filaActual}`, totalVisitantesTabla, 15)}${celdaTexto(
      `C${filaActual}`,
      '—',
      15
    )}${celdaTexto(`D${filaActual}`, '—', 15)}${celdaNumero(
      `E${filaActual}`,
      Number(shareTotal.toFixed(4)),
      16
    )}</row>`
  );

  const merges = [
    'A1:E1',
    'A2:E2',
    'A4:E4',
    'C5:E5',
    'C6:E6',
    'C7:E7',
    'C8:E8',
    'C9:E9',
    'A11:E11',
  ];

  const sheetXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <sheetViews><sheetView workbookViewId="0"/></sheetViews>
  <sheetFormatPr defaultRowHeight="18"/>
  <cols>
    <col min="1" max="1" width="26" customWidth="1"/>
    <col min="2" max="2" width="18" customWidth="1"/>
    <col min="3" max="3" width="24" customWidth="1"/>
    <col min="4" max="4" width="18" customWidth="1"/>
    <col min="5" max="5" width="20" customWidth="1"/>
  </cols>
  <sheetData>${filas.join('')}</sheetData>
  <mergeCells count="${merges.length}">${merges
    .map((m) => `<mergeCell ref="${m}"/>`)
    .join('')}</mergeCells>
  <pageMargins left="0.5" right="0.5" top="0.6" bottom="0.6" header="0.3" footer="0.3"/>
  <pageSetup orientation="portrait" fitToWidth="1" fitToHeight="0"/>
</worksheet>`;

  // Estilos:
  // 0: Normal
  // 1: Título Navy (#0D1F3C, blanco negrita 13pt, centrado)
  // 2: Subtítulo Azul claro (#EFF6FF, texto navy 10pt, centrado)
  // 3: Título de Sección (#1E3A8A, blanco negrita 10.5pt, izquierda)
  // 4: Cabecera de tabla izquierda (#E2E8F0, navy negrita, borde)
  // 5: Cabecera de tabla centrada (#E2E8F0, navy negrita, borde)
  // 6: Fila blanca texto izquierda (borde)
  // 7: Fila blanca número entero centrado (borde)
  // 8: Fila zebra (#F8FAFC) texto izquierda (borde)
  // 9: Fila zebra número entero centrado (borde)
  // 10: Fila zebra porcentaje centrado (borde)
  // 11: Fila blanca porcentaje centrado (borde)
  // 12: Fila blanca texto centrado (borde)
  // 13: Fila zebra texto centrado (borde)
  // 14: Fila Total izquierda (#DBEAFE, negrita, borde)
  // 15: Fila Total número/centrado (#DBEAFE, negrita, borde)
  // 16: Fila Total porcentaje (#DBEAFE, negrita, borde)
  const stylesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <fonts count="5">
    <font><sz val="10"/><color rgb="FF1E293B"/><name val="Calibri"/></font>
    <font><b/><sz val="13"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font>
    <font><sz val="10"/><color rgb="FF1E3A8A"/><name val="Calibri"/></font>
    <font><b/><sz val="10.5"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font>
    <font><b/><sz val="10"/><color rgb="FF0D1F3C"/><name val="Calibri"/></font>
  </fonts>
  <fills count="7">
    <fill><patternFill patternType="none"/></fill>
    <fill><patternFill patternType="gray125"/></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FF0D1F3C"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFEFF6FF"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FF1E3A8A"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFE2E8F0"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFF8FAFC"/></patternFill></fill>
  </fills>
  <borders count="2">
    <border><left/><right/><top/><bottom/><diagonal/></border>
    <border>
      <left style="thin"><color rgb="FFCBD5E1"/></left>
      <right style="thin"><color rgb="FFCBD5E1"/></right>
      <top style="thin"><color rgb="FFCBD5E1"/></top>
      <bottom style="thin"><color rgb="FFCBD5E1"/></bottom>
      <diagonal/>
    </border>
  </borders>
  <cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
  <cellXfs count="17">
    <xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
    <xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="0" fontId="2" fillId="3" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="0" fontId="3" fillId="4" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="center" indent="1"/></xf>
    <xf numFmtId="0" fontId="4" fillId="5" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="center" indent="1"/></xf>
    <xf numFmtId="0" fontId="4" fillId="5" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="center" indent="1"/></xf>
    <xf numFmtId="3" fontId="4" fillId="0" borderId="1" xfId="0" applyFont="1" applyBorder="1" applyNumberFormat="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="0" fontId="0" fillId="6" borderId="1" xfId="0" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="center" indent="1"/></xf>
    <xf numFmtId="3" fontId="4" fillId="6" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyNumberFormat="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="9" fontId="4" fillId="6" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyNumberFormat="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="9" fontId="4" fillId="0" borderId="1" xfId="0" applyFont="1" applyBorder="1" applyNumberFormat="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="0" fontId="0" fillId="6" borderId="1" xfId="0" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="0" fontId="4" fillId="3" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="center" indent="1"/></xf>
    <xf numFmtId="3" fontId="4" fillId="3" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyNumberFormat="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="9" fontId="4" fillId="3" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyNumberFormat="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
  </cellXfs>
</styleSheet>`;

  const contentTypesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
  <Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
  <Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
</Types>`;

  const rootRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`;

  const workbookXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheets>
    <sheet name="Reporte Accesos" sheetId="1" r:id="rId1"/>
  </sheets>
</workbook>`;

  const workbookRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`;

  return crearZip([
    { nombre: '[Content_Types].xml', contenido: contentTypesXml },
    { nombre: '_rels/.rels', contenido: rootRelsXml },
    { nombre: 'xl/workbook.xml', contenido: workbookXml },
    { nombre: 'xl/_rels/workbook.xml.rels', contenido: workbookRelsXml },
    { nombre: 'xl/styles.xml', contenido: stylesXml },
    { nombre: 'xl/worksheets/sheet1.xml', contenido: sheetXml },
  ]);
}

export function descargarReporteExcel(params: {
  reporte: ReporteResumenResponse;
  fechaInicio: string;
  fechaFin: string;
  areaNombre: string;
}): void {
  const bytes = construirReporteExcelXlsx(params);
  const copia = new Uint8Array(bytes.byteLength);
  copia.set(bytes);
  const blob = new Blob([copia.buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `reporte_accesos_rezola_${params.fechaInicio}_${params.fechaFin}.xlsx`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
