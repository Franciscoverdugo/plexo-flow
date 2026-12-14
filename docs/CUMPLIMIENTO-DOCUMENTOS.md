# Documentos de Plexo Flow: matriz de cumplimiento

Revisión del 13 de diciembre de 2026. Cubre el **documento del procedimiento** que genera cada flujo
(`/flujo/:id/documento`) y la **impresión del proceso ISO** (`/print/process/:id`).

> Alcance de esta matriz: dice qué requisitos de información documentada atiende el documento que genera la app y qué falta.
> **No** significa que la app ni una empresa que la use estén certificadas: la certificación evalúa el sistema de gestión
> completo de la empresa, con auditoría de un organismo acreditado.

## Referencias

| Referencia | Para qué se usa aquí |
|---|---|
| **ANSI/ISO/ASQ Q9001-2015** (adopción estadounidense, idéntica a ISO 9001:2015) | Eje principal: 4.4 enfoque a procesos; 5.3 roles; 6.1 riesgos; 7.5 información documentada; 9.1 seguimiento y medición |
| ANSI/ISO/ASQ Q9000-2015 | Vocabulario (información documentada, registro, procedimiento, revisión) |
| ISO 10013:2021 (guía para la información documentada del SGC) | Estructura del documento: identificación, objetivo, alcance, responsabilidades, definiciones, actividades, registros, referencias, historial |
| ISO 5807:1985 (equivale a ANSI X3.5-1970) | Símbolos del diagrama de flujo: terminador, proceso, decisión, proceso predefinido |
| BPMN 2.0.2 (OMG; ISO/IEC 19510:2013) | Equivalencias en la leyenda (evento, tarea, compuerta, subproceso) y carriles por área |
| NMX-CC-9001-IMNC-2015 | Solo nota de equivalencia: es la adopción mexicana de ISO 9001:2015, con los mismos requisitos y numeración |

## Matriz

| Requisito (ANSI/ISO/ASQ Q9001-2015) | Cómo lo cubre Plexo Flow | Hueco o mejora pendiente |
|---|---|---|
| **4.4.1 a)** Entradas requeridas y salidas esperadas | Ficha del proceso: proveedores, entradas, salidas y clientes; sección «Entradas y salidas (SIPOC)» | — |
| **4.4.1 b)** Secuencia e interacción de procesos | Diagrama por áreas con actividades numeradas y decisiones; el tipo «subproceso» enlaza a otro flujo | El documento no lista los procesos vecinos (proveedor y cliente internos) como enlaces |
| **4.4.1 c)** Criterios y métodos (seguimiento, mediciones, indicadores) | «Indicadores de desempeño», calculados del flujo: punta a punta, % valor agregado, traspasos, retrabajos, cuello de botella | Los indicadores del flujo no tienen meta; las metas viven en el módulo de Indicadores, no en el documento |
| **4.4.1 d)** Recursos necesarios | Campo «Recursos» de la ficha | — |
| **4.4.1 e)** Responsabilidades y autoridades | Dueño del proceso; tabla de responsabilidades por área (qué actividades ejecuta); responsable por actividad | Sin matriz RACI formal |
| **4.4.1 f)** Riesgos y oportunidades (6.1) | «Riesgos y acciones»: severidad, acción, responsable, fecha compromiso y estado; los vencidos se marcan en la lista | No hay probabilidad ni detección (NPR) en el flujo; el AMEF completo está en el módulo de procesos ISO |
| **4.4.1 g)** Evaluar y cambiar el proceso | Análisis del flujo, problemas con seguimiento, nueva revisión con descripción del cambio | — |
| **4.4.1 h)** Mejora | Problemas → acciones; módulo de Kaizen | Falta un enlace directo de problema a Kaizen |
| **4.4.2** Mantener y conservar información documentada | Revisiones congeladas; las anteriores quedan «reemplazadas» y se conservan | — |
| **5.3** Roles, responsabilidades y autoridades | Roles por empresa (solo consulta, editor, dueño de proceso, administrador); solo el dueño o el administrador aprueba | — |
| **7.5.2 a)** Identificación y descripción (título, fecha, autor, número de referencia) | Bloque de identificación: empresa, título, código, revisión, estado, vigente desde, próxima revisión, dueño; elaboró, revisó y aprobó con fecha; encabezado y «Página X de Y» en cada hoja | — |
| **7.5.2 b)** Formato y medio | Documento web con impresión carta y PDF; estructura fija según ISO 10013 | — |
| **7.5.2 c)** Revisión y aprobación | Flujo de revisión: enviar (editor) → revisar con firma (editor) → aprobar con firma (dueño o administrador) o rechazar con motivo | La misma persona puede elaborar, revisar y aprobar (necesario en empresas de una persona): la app lo advierte al aprobar y queda registrado, pero no lo impide |
| **7.5.3.1 a)** Disponible e idóneo donde se necesita | Vigente en línea para todos los miembros; por defecto se muestra la revisión vigente | Sin aviso automático cuando se publica una revisión nueva |
| **7.5.3.1 b)** Protección (confidencialidad, uso inadecuado, integridad) | Datos aislados por empresa (con pruebas); permisos por rol; copia congelada con huella SHA-256; bitácora de auditoría | Sin sello de tiempo de un tercero ni cadena de custodia (tipo NOM-151); la firma es contraseña, sin segundo factor |
| **7.5.3.2 a)** Distribución, acceso, recuperación y uso | Acceso por rol; historial navegable; leyenda «copia impresa no controlada» en cada hoja | Sin registro de quién leyó o recibió cada revisión (acuse de lectura o capacitación) |
| **7.5.3.2 b)** Almacenamiento y preservación (legibilidad) | Base de datos con revisiones; PDF desde el navegador | Respaldos automáticos de la base de datos del VPS pendientes |
| **7.5.3.2 c)** Control de cambios (versiones) | Número de revisión consecutivo, descripción del cambio, estados (en revisión, vigente, reemplazada, rechazada), historial de cambios en el documento | Sin vista que compare dos revisiones (diferencias) |
| **7.5.3.2 d)** Conservación y disposición | Campo «Conservación de registros»; las revisiones no se borran | El plazo es texto: el sistema no lo aplica ni avisa al vencer. Sin disposición controlada |
| **7.5.3.2** Documentos externos | Sección «Referencias» | Los documentos externos no tienen control propio (vigencia ni versión) |
| **7.5.3.2** Registros como evidencia, protegidos contra cambios | Problemas, revisiones y bitácora con fecha y autor; la revisión aprobada no se edita | Los registros operativos (los formatos que se llenan) no viven en la app |
| **9.1** Seguimiento y medición | Indicadores del flujo en el documento; módulo de Indicadores con gráfica de control | Ver 4.4.1 c) |

### Estructura del documento (guía ISO 10013)

Bloque de identificación y control · firmas Elaboró / Revisó / Aprobó · 1 Objetivo · 2 Alcance · 3 Responsabilidades ·
4 Definiciones · 5 Entradas y salidas (SIPOC) · 6 Recursos · 7 Diagrama del proceso con leyenda de símbolos ·
8 Descripción de actividades · 9 Registros y documentos relacionados · 10 Indicadores de desempeño · 11 Riesgos y acciones ·
12 Referencias · 13 Historial de cambios. Cada hoja impresa lleva empresa, código, revisión, título, «Página X de Y»
y la leyenda de copia no controlada. Un borrador o una revisión no vigente salen con marca de agua.

### Diagrama (ISO 5807 / BPMN 2.0)

| Pieza | ISO 5807 / ANSI X3.5 | BPMN 2.0 |
|---|---|---|
| Inicio / fin | Terminador | Evento de inicio / fin |
| Trabajo | Proceso | Tarea |
| Decisión | Decisión | Compuerta exclusiva |
| Subproceso | Proceso predefinido (líneas laterales dobles) | Subproceso |
| Espera | (sin símbolo propio; contorno punteado) | Evento intermedio de tiempo |
| Sistema | Proceso con marco interno | Tarea de servicio |
| Áreas | — | Carriles (*lanes*) |

Pendiente: exportar el diagrama en XML BPMN 2.0 para abrirlo en otras herramientas.

## Firma electrónica

La aprobación pide la contraseña del firmante y guarda quién, cuándo y el significado de la firma (revisó / aprobó), más una
huella SHA-256 del contenido. Sigue el espíritu de 21 CFR Part 11 (§11.50 y §11.200), pero **no** se declara cumplimiento de
Part 11: esa regla aplica a industrias reguladas por la FDA y exige además validación del sistema, segundo componente de
identificación y controles administrativos.

## Prioridad sugerida para cerrar huecos

1. Respaldos automáticos de la base de datos (7.5.3.2 b).
2. Opción por empresa para exigir que apruebe otra persona (7.5.2 c); el aviso ya existe.
3. Aviso por correo de revisión publicada y de próxima revisión por vencer (7.5.3.1 a). Requiere envío de correo.
4. Comparar revisiones (7.5.3.2 c) y acuse de lectura (7.5.3.2 a).
5. Metas en los indicadores del flujo (4.4.1 c) y enlace de problema a Kaizen (4.4.1 h).
