# Changelog

## Sin publicar — Plexo Flow

- Lienzo de flujos (estilo pizarra): carriles, 10 tipos de pieza, tiempos, valor, sistema/papel, problemas y documentos anotados,
  deshacer/rehacer, atajos, acomodar automático, análisis (ruta más larga, % valor, traspasos, cuello de botella), plantillas.
- Empresas y equipos: registro con verificación por correo, invitaciones por enlace, roles por empresa, datos aislados entre empresas.
- Conectar Claude: tokens personales y servidor MCP con edición en lote (todo o nada).
- Seguimiento de problemas: estado (abierto, en proceso, resuelto), responsable y fecha compromiso; pestañas de pendientes,
  vencidos y resueltos; los resueltos ya no cuentan en el análisis. Claude puede darles seguimiento (`seguimiento_problema`).
- Documento del flujo (procedimiento listo para imprimir o PDF): objetivo, áreas, diagrama vertical por áreas, pasos numerados,
  decisiones, documentos, indicadores, problemas con acciones y firmas.
- Lienzo: al crear una pieza el cursor queda en su nombre (Enter guarda, Tab sigue); la vista sigue a la pieza nueva.
- Todo en español: pantallas de procesos, kaizen, indicadores y administración; reporte PPT; mensajes del sistema (es-MX).
- Corrección: dos cambios casi simultáneos sobre la misma pieza ya no se pisan (se guarda solo lo que cambió).
- Documento controlado del flujo (ANSI/ISO/ASQ Q9001-2015 4.4 y 7.5, guía ISO 10013): ficha del proceso (código, dueño, alcance,
  SIPOC, recursos, definiciones, referencias, conservación), revisiones congeladas con elaboró/revisó/aprobó y firma electrónica
  (contraseña + huella SHA-256), vigente/reemplazada/rechazada, historial de cambios, encabezado y «Página X de Y» en cada hoja,
  leyenda de símbolos ISO 5807 / BPMN 2.0. Matriz de cumplimiento en `docs/CUMPLIMIENTO-DOCUMENTOS.md`.
- Impresión del proceso ISO: elaboró, envió a revisión, historial de cambios y página X de Y.
- MCP: `editar_ficha` y `revisiones_documento` (Claude puede preparar y enviar a revisión; aprobar lo hace una persona).
- Celular y tablet: menú deslizable con barra superior, lienzo con gestos (arrastrar, pellizcar), botones «Paso siguiente» y
  «Problema», panel inferior compacto, manijas grandes; Problemas en tarjetas; tablas con desplazamiento propio; documento con
  controles plegables. Probado a 390 y 820 px, vertical y horizontal.
- Corrección: el panel de Django pasa a /admin-django/; /admin/... (Usuarios, Bitácora, Metas, Fuentes) fallaba al recargar.
- Lienzo en cuadrícula: cada pieza con tamaño fijo y centrada en su celda (columna × fila de su carril); al soltar se ajusta
  a la celda más cercana; «Acomodar» usa la misma geometría. Cada paso muestra su número, el mismo del documento.
- Clasificación de valor de LeanFlow en cada recuadro (VA agrega valor · NNVA necesario · NVA desperdicio): etiqueta en el
  cuadro (o «¿VA?» si falta), selector de un toque (también en celular), barra de tiempo por clase en el análisis, columna y
  etiqueta en el documento, y Claude la maneja (`agregar_paso` / `editar_paso` con `valor`). La API acepta VA/NNVA/NVA.
- Cuadrícula visible en el lienzo (celdas por columna y fila de cada carril). En celular y tablet, barra inferior con botones
  grandes (Paso, Agregar, Análisis, Más) y encabezado reducido; el paso nuevo se conecta solo al último.
- Figuras al estilo LeanFlow, legibles impresas en blanco y negro: número «02», franja «VA | 1 + 8 h», semáforo de cuello de
  botella, mano de actividad manual (campo nuevo `manual`), inicio/fin en blanco y negro, decisión en rombo con su franja.
- Las figuras no salen de su carril al arrastrarlas; botones + / − para agregar o quitar filas a cada carril (también en celular).
- Conectar dos figuras con «Conectar» y un toque/clic en el destino. Cuadrícula continua y ligera entre carriles. Notas compactas.
- Formato documental Plexo (aprobado): hoja de proceso HP-ÁREA-NNN con símbolos ASME (operación, transporte, inspección,
  demora, almacén), demoras como renglones NVA y totales; en celular y tablet el flujo abre primero en la hoja (tarjetas) y el
  lienzo queda para editar. Piezas nuevas Transporte y Almacén. Códigos PRO-ÁREA-NNN, revisión de dos dígitos (Rev. 01) y folio
  REG-PA-AAAA-NNNN para problemas. Encabezado con el logo de la empresa del cliente (se sube en Equipo; PNG/JPG/WebP).
- Kaizen sobre un paso (explosión de LeanFlow): idea, problema, contramedida, responsable, fecha, estado y resultado antes/después,
  folio KZ-AAAA-NNNN; se ve en el lienzo, la hoja de proceso y el procedimiento (sección «Mejoras (Kaizen)»); MCP `anotar_kaizen`.
- Marca manual de cuello de botella con un toque (además del calculado).
- Hoja de proceso en celular: encabezado y firmas apilados, aviso de borrador arriba (marca de agua solo al imprimir), barra de valor
  ligera, leyenda ordenada; códigos con abreviatura de área y consecutivo por área (PRO-PRD-001, HP-PRD-001).
- Infraestructura: `servir.sh` (modo producción con gunicorn + WhiteNoise, visible en la red), páginas cargadas por partes
  (la carga inicial bajó de 694 KB a 40 KB), favicon, cookies seguras y HSTS con `LEANFLOW_HTTPS=1`.

## 0.1.0 (2026-12-07)

First version: process catalog and revisions, swimlane editor, failure log and PFMEA, Kaizen with Black Belt review and savings validation, triple constraint, improvement dashboard, process control (scorecard, control chart, bowler, PDCA), SOP control, metrics, audit trail, guest mode, sample data.
