// Lista de informes para las pantallas (sin código de servidor).
export const REPORT_LIST = [
  { id: 'general', title: 'Balance general', hint: 'Activos, pasivos y patrimonio a la fecha final.' },
  { id: 'resultados', title: 'Estado de resultados', hint: 'Ingresos, costos, gastos y utilidad del periodo.' },
  { id: 'flujo', title: 'Flujo de efectivo', hint: 'De dónde entró y en qué salió la plata (método directo).' },
  { id: 'prueba', title: 'Balance de prueba', hint: 'Saldo inicial, débitos, créditos y saldo final por cuenta.' },
  { id: 'mayor', title: 'Libro mayor y balances', hint: 'Resumen por cuenta de 4 dígitos (libro oficial).' },
  { id: 'diario', title: 'Libro diario', hint: 'Todos los comprobantes en orden de fecha.' },
  { id: 'auxiliar', title: 'Auxiliar por cuenta', hint: 'Movimientos de una cuenta con saldo acumulado.' },
  { id: 'terceros', title: 'Saldos por tercero', hint: 'Cartera de clientes, proveedores u otra cuenta por tercero.' },
] as const;
export const REPORTS: Record<string, { title: string; hint: string }> = Object.fromEntries(REPORT_LIST.map((r) => [r.id, { title: r.title, hint: r.hint }]));
