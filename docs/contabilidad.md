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

## Etapas siguientes
2. Compras y gastos con retenciones (ReteFuente, ReteIVA, ReteICA) y cuentas por cobrar/pagar por edades.
3. Bancos: importar extractos, conciliación y reglas de categorización automática.
4. Automatización: comprobantes recurrentes, calendario tributario con recordatorios, informes programados por correo, cierre de año, API y webhooks.
5. Inventario (kárdex promedio ponderado) enlazado con insumos y costo de ventas.
