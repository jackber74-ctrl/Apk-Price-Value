# Contabilidad avanzada: plan por etapas

Módulo contable dentro de Apk Price Value, tomando Siigo como referencia pero más simple de usar y con más automatización.
Está en `/app/contabilidad` y lo incluye el plan Pro+Plus (función `advanced`).

## Tablas
| Tabla | Para qué |
|---|---|
| `acc_accounts` | Plan de cuentas por persona (PUC base editable). `postable` = auxiliar que recibe movimientos. |
| `acc_thirds` | Terceros: clientes, proveedores, empleados. |
| `acc_cost_centers` | Centros de costo. |
| `acc_entries` | Comprobantes (CC, CI, CE, FC, FV, RC, NC, AP) con consecutivo por tipo. `source/source_ref` evita contabilizar dos veces. |
| `acc_lines` | Líneas débito/crédito con cuenta, tercero y centro de costo. |
| `users.acc_settings` | Cuentas que usa la contabilización automática. |

## Etapa 1 (este PR)
- PUC base, terceros, centros de costo, comprobantes con validación de partida doble, edición, anulación y duplicado.
- Informes: balance general, estado de resultados, flujo de efectivo, balance de prueba (por nivel), libro mayor y balances, libro diario, auxiliar por cuenta, saldos por tercero. Filtros por fecha, cuenta, tercero y centro de costo.
- Exportar todo a Excel (.xlsx), CSV y PDF; "Estados financieros en un Excel" (una hoja por informe).
- Importar plan de cuentas, terceros y asientos desde Excel o CSV, con revisión previa y plantillas.
- Automatización: cada factura de venta, abono y anulación se contabiliza sola (idempotente).

## Etapa 2: compras e impuestos
- `acc_purchases`: compras y gastos con IVA descontable, ReteFuente (tabla vigente desde julio 2026, Decreto 572/2025), ReteIVA y ReteICA; pagos totales o parciales (CE).
- Resumen para los formularios 300 y 350; tarifas editables en Impuestos. Cartera y cuentas por pagar por edades.

## Etapa 3: bancos
- `acc_bank_lines`, `acc_rules`: importar extractos (Excel/CSV de cualquier banco), sin duplicados; sugerencias por coincidencia, regla o historial; conciliación con partidas en tránsito.

## Etapa 4: automatización
- `acc_recurring`: comprobantes que se registran solos (o solo recuerdan), con puesta al día.
- `acc_obligations`: calendario tributario con el valor estimado de cada declaración; periodos en cero no avisan.
- `acc_schedules`: informes por correo en Excel (Resend: `RESEND_API_KEY`, `MAIL_FROM`).
- Cierre del año (CR a 3605/3610) y reabrir.
- `acc_api_tokens` + `/api/v1/contabilidad/*` (Bearer `apv_…`); `acc_webhooks` firmados con HMAC (`X-APV-Signature`).
- Cron diario `/api/cron/contabilidad` (6 a. m. Colombia) protegido con `CRON_SECRET`.

## Etapa 5: inventario
- `acc_items`, `acc_stock_moves`: kárdex con costo promedio ponderado; saldo y promedio salen de sumar movimientos.
- Compras con producto y cantidad suman unidades (la línea va a la cuenta de inventario del producto).
- Facturas de venta con un producto del mismo nombre descuentan unidades y generan el costo de ventas (CC, débito 613595, crédito 143505); al anular, se devuelven.
- Ajustes manuales (saldo inicial, mermas) con su comprobante; informe «Inventario valorizado» y alerta de stock mínimo.

## Variables de entorno nuevas
- `CRON_SECRET` (obligatoria para el trabajo diario), `RESEND_API_KEY` y `MAIL_FROM` (opcionales, para correos).

## Módulos vinculados, importar y exportar
- **Directorio único** (`src/lib/links.ts`): `acc_thirds.customer_id` / `supplier_id` enlazan cada tercero con su cliente del cotizador y su proveedor. `syncDirectory` completa lo que falte en cada lado al listar o guardar (por documento; sin documento, por nombre). Editar en un módulo copia los datos al otro; borrar en uno solo lo quita de ese módulo (`skip_*`).
- **Trazabilidad**: `GET /api/vinculos?tipo=cotizacion|factura|comprobante|compra&id=` devuelve la cadena cotización → factura → factura DIAN → FV / RC / NC / costo de venta → banco conciliado. El componente `DocTrail` la muestra en el cotizador, la factura, el comprobante y las compras.
- **Inventario conectado**: «Traer productos e insumos de la calculadora» crea los `acc_items` que falten (`product_id` / `supply_id`).
- **Importar** (`src/lib/data-io.ts` + `src/lib/data-import.ts`): clientes y proveedores, productos (con cantidad inicial), insumos, gastos fijos y ventas históricas (comprobante FV con `source = 'venta-importada'`, sin crear facturas). Vista previa con nuevos / actualizados / ya importados. Los asientos importados llevan huella (`source_ref = 'h:…'`) y no se duplican.
- **Exportar** (`src/lib/acc/export.ts`): paquete para el contador (.zip con Excel, PDF y diario CSV) y movimientos en columnas de Siigo Nube, World Office y Alegra (verificar contra la plantilla vigente de cada programa).
- **Copia de seguridad** (`src/lib/backup.ts`, `/api/respaldo`): JSON comprimido y firmado con `AUTH_SECRET`; se restaura solo en la misma cuenta, con los mismos ids, en una transacción.

## Panel financiero y automatización (diciembre 2026)

- `/app/panel` (página de inicio de la app): ventas del mes y del año (facturas + ventas históricas importadas, sin IVA), utilidad real, caja y bancos, cartera, cuentas por pagar, cotizaciones abiertas, punto de equilibrio con avance del mes, margen planeado contra margen con costos de hoy y margen real, próximas fechas. Lógica en `src/lib/panel.ts` y `src/lib/panel-core.ts`.
- Punto de equilibrio = gastos fijos del mes ÷ margen de contribución. El margen es real (ingresos 41 menos costos 6 del año) cuando hay contabilidad con costo de ventas; si no, el planeado de la calculadora avanzada.
- Alertas: facturas vencidas, cotizaciones aprobadas sin facturar, stock bajo (mínimo del inventario), productos cuyo margen con los costos de hoy quedó bajo el elegido (con el insumo que subió en los últimos 90 días, tabla `supply_price_history`) y declaraciones en los próximos 15 días.
- Bancos: al subir un extracto, una entrada que coincide con el saldo de una factura y menciona su número o el cliente se registra sola como pago (RC) y queda conciliada. Si solo coincide el valor, queda como sugerencia. «Deshacer» reversa el pago y la factura vuelve a quedar pendiente.
- Las facturas nuevas o cambiadas se contabilizan al instante (antes esperaban a abrir la contabilidad).

## Clientes y correcciones (diciembre 2026)

- `/app/clientes` (menú Ventas): ficha completa del cliente (documento, tipo de persona, IVA, ciudad, notas), búsqueda, «solo los que deben», exportar, y por cliente: facturado, saldo, vencido, sus facturas y cotizaciones. Botones «Nueva cotización» y «Facturarle» (`?cliente=id` en cotizador y facturación).
- Al emitir una factura, el cliente escrito queda guardado o actualizado en Mis clientes (mismo documento sin puntos, o mismo nombre sin documento). Un campo vacío no borra el dato guardado. El consumidor final no se guarda.
- «Corregir» factura: abre una copia editable; al emitir sale con número nuevo y la original queda anulada con el motivo (la contabilidad hace la NC y pasa los abonos a la nueva). No se reescribe una factura emitida, para no romper la numeración ni los libros.
- «Corregir» compra (solo sin pagos): se registra la nueva y la anterior se anula con su comprobante e inventario.

## Más fácil que Siigo (diciembre 2026)

- Panel: «¿Cómo voy?» (frases simples desde los números del panel, `insights` en panel-core) y «Primeros pasos» (8 a 10 pasos, se puede ocultar).
- Cobros: `src/lib/collect.ts` arma el recordatorio de una factura y el estado de cuenta para WhatsApp (wa.me) o correo; usa `users.biz_pay_info` («Cómo te pagan» en Mi cuenta).
- Buscador global (botón Buscar o Ctrl+K, `QuickFind` + `/api/buscar`): acciones rápidas y datos de clientes, facturas, cotizaciones, cálculos, productos, insumos, compras, terceros y cuentas. `?nueva=1` / `?nuevo=1` abren el formulario vacío.
- Extractos: sin encabezado (columnas adivinadas por contenido, `guessStatement`), fechas AAAAMMDD, con hora o con mes en letras.

## Herramientas para el contador (PR #30)

- **Revisión y cierre** (`/app/contabilidad/revision`, `src/lib/acc/review.ts`): revisa sola los libros (asientos sin contabilizar o descuadrados, saldos contra su naturaleza, fechas futuras, terceros faltantes o duplicados, saltos en la numeración, extractos sin conciliar, inventario negativo, exceso de «Diversos») y lleva la lista de cierre del mes. Cerrar el mes guarda `users.acc_locked_until`: `insertEntry`, `updateEntry`, `voidEntry` y la emisión de facturas rechazan fechas en un período cerrado (salvo el asiento de cierre).
- **Cuenta sugerida** (`src/lib/acc/suggest.ts`, `/api/contabilidad/sugerir-cuenta`): al escribir el detalle de una compra propone la cuenta: primero lo que el usuario ya usó, luego reglas por palabras clave, luego la cuenta más usada con ese proveedor.
- **Acceso para el contador** (`acc_shares`, `src/lib/acc/share.ts`): enlace `/contador/<token>` de solo lectura, con vencimiento y revocable; solo se guarda el hash del token. Ve informes, revisión, paquete y exógena. Deja de funcionar si el dueño baja de plan.
- **Exógena** (`src/lib/acc/exogena.ts`): borrador de 1001, 1007, 1008 y 1009 por tercero con DV, cuantías menores agrupadas en 222222222. Es un borrador: los conceptos y topes deben confirmarse con la resolución del año y el prevalidador DIAN.
- **Punto de venta** (`/app/pos`, `src/lib/pos.ts`, tabla `pos_closings`): catálogo de cálculos guardados, productos e inventario (lector de código de barras por el campo de búsqueda), cobro con cambio, cada venta es una factura de contado que se contabiliza sola; caja del día por medio de pago y cierre de caja con diferencia.

## Equipo, historial, soportes, nómina, documento soporte y asistente (PR #30)

- **Equipo** (`team_members`, `src/lib/team*.ts`, `/app/equipo`): invitación por enlace de un solo uso con rol administrador, contador o vendedor. La cookie `apv_biz` elige el negocio; `requireUser` devuelve el id del dueño y revisa el rol con la ruta y el método que pone el middleware (firmados con `mwMark`, el navegador no puede falsificarlos). Las rutas fuera del middleware (`/api/account`, `/api/auth`) siempre son de la persona misma, salvo el perfil.
- **Historial de cambios** (`activity_log`, `/app/actividad`): cada escritura que pasa por `requireUser` queda con quién, qué y cuándo.
- **Soportes adjuntos** (`attachments`, `<Attachments>`): en la base, 4 MB por archivo y 500 MB por negocio; las fotos se achican en el navegador.
- **Nómina** (`src/lib/nomina*.ts`, `/app/nomina`): valores 2025–2027, jornada 44/42 h y recargo dominical por fecha, aportes con redondeo PILA, exoneración art. 114-1, provisiones, desprendibles, PILA por entidad, comprobante NE (`source = 'nomina'`) y CUNE por empleado.
- **Documento soporte** (`support_docs`, `/app/contabilidad/soporte`): sale de una compra sin IVA; numeración DIAN propia y CUDS. No contabiliza (la compra ya lo hizo).
- **Factura electrónica desde Facturación**: `POST /api/facturas/:id/electronica` con el proveedor de Mi cuenta (Factus); guarda número y CUFE.
- **Asistente** (`src/lib/assistant.ts`, `/app/asistente`): Claude con `ANTHROPIC_API_KEY` (modelo `ASSISTANT_MODEL`, límite `ASSISTANT_DAILY_LIMIT`, uso en `ai_usage`); sin clave responde con «¿Cómo voy?» y alertas.
