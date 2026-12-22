// Varios usuarios en un mismo negocio: qué puede hacer cada rol y cómo se lee la actividad.
export const ROLES = ['admin', 'contador', 'vendedor'] as const;
export type Role = (typeof ROLES)[number];

export const ROLE_INFO: Record<Role, { label: string; detail: string }> = {
  admin: { label: 'Administrador', detail: 'Puede hacer todo menos manejar el equipo, restaurar copias y cambiar el plan.' },
  contador: { label: 'Contador', detail: 'Ve todo y trabaja en Contabilidad (asientos, compras, bancos, cierres). No factura ni cambia precios.' },
  vendedor: { label: 'Vendedor', detail: 'Solo vende: punto de venta, facturas, cotizaciones y clientes. No ve utilidades ni la contabilidad.' },
};

const starts = (path: string, prefixes: string[]) => prefixes.some((p) => path === p || path.startsWith(`${p}/`) || path.startsWith(`${p}?`));

/** Rutas que nadie fuera del dueño toca, sin importar el rol. */
const OWNER_ONLY = ['/api/billing', '/api/equipo', '/api/contabilidad/api-tokens', '/api/contabilidad/webhooks'];
const VENDEDOR_ALL = ['/api/pos', '/api/facturas', '/api/clientes', '/api/cotizaciones', '/api/buscar', '/api/search', '/api/adjuntos', '/api/data/estimates', '/api/data/customers'];
const VENDEDOR_READ = ['/api/plan', '/api/settings', '/api/data', '/api/vinculos', '/api/einvoice', '/api/account/profile'];

/** ¿Este rol puede hacer esta petición en el negocio de otra persona? */
export function roleAllows(role: Role, method: string, path: string): boolean {
  const m = method.toUpperCase();
  const read = m === 'GET' || m === 'HEAD';
  if (starts(path, OWNER_ONLY)) return false;
  if (role === 'admin') return !(path.startsWith('/api/respaldo') && !read) && !(path.startsWith('/api/account') && path !== '/api/account/profile');
  if (role === 'contador') {
    if (path.startsWith('/api/account') && path !== '/api/account/profile') return false;
    if (read) return true;
    if (path.startsWith('/api/data/acc_')) return true;
    return starts(path, ['/api/contabilidad', '/api/adjuntos', '/api/nomina', '/api/soporte', '/api/asistente']) && !starts(path, ['/api/contabilidad/contador']);
  }
  if (starts(path, VENDEDOR_ALL)) return true;
  return read && starts(path, VENDEDOR_READ);
}

/** Páginas del menú que ve cada rol (prefijos de /app). null = todas. */
export function roleSections(role: Role | null): string[] | null {
  if (!role || role === 'admin') return null;
  if (role === 'vendedor') return ['/app/pos', '/app/facturacion', '/app/cotizador', '/app/clientes', '/app/calculadora'];
  return null;
}

const LABELS: [RegExp, Record<string, string>][] = [
  [/^\/api\/facturas\/\d+/, { PATCH: 'Cambió el pago o el estado de una factura', DELETE: 'Anuló una factura' }],
  [/^\/api\/facturas\/config/, { PUT: 'Cambió la configuración de facturación' }],
  [/^\/api\/facturas/, { POST: 'Emitió una factura' }],
  [/^\/api\/pos/, { POST: 'Cerró la caja' }],
  [/^\/api\/clientes\/\d+/, { PUT: 'Editó un cliente', PATCH: 'Editó un cliente', DELETE: 'Borró un cliente' }],
  [/^\/api\/clientes/, { POST: 'Creó un cliente' }],
  [/^\/api\/contabilidad\/asientos\/\d+/, { PUT: 'Editó un comprobante contable', DELETE: 'Anuló un comprobante contable' }],
  [/^\/api\/contabilidad\/asientos/, { POST: 'Registró un comprobante contable' }],
  [/^\/api\/contabilidad\/compras\/\d+/, { POST: 'Registró un pago de una compra', DELETE: 'Anuló una compra' }],
  [/^\/api\/contabilidad\/compras/, { POST: 'Registró una compra' }],
  [/^\/api\/contabilidad\/bancos/, { POST: 'Trabajó en bancos y conciliación' }],
  [/^\/api\/contabilidad\/revision/, { POST: 'Cambió el cierre del mes' }],
  [/^\/api\/contabilidad\/cierre/, { POST: 'Hizo el cierre del año' }],
  [/^\/api\/contabilidad\/cuentas/, { POST: 'Creó una cuenta contable', PUT: 'Editó una cuenta contable', DELETE: 'Borró una cuenta contable' }],
  [/^\/api\/contabilidad\/inventario/, { POST: 'Movió inventario', PUT: 'Editó un ítem de inventario', DELETE: 'Borró en inventario' }],
  [/^\/api\/contabilidad\/recurrentes/, { POST: 'Trabajó en recurrentes', PUT: 'Editó un recurrente', DELETE: 'Borró un recurrente' }],
  [/^\/api\/contabilidad\/importar/, { POST: 'Importó datos a la contabilidad' }],
  [/^\/api\/contabilidad\/contador/, { POST: 'Creó un acceso para el contador', DELETE: 'Quitó un acceso del contador' }],
  [/^\/api\/contabilidad\/impuestos/, { PUT: 'Cambió la configuración de impuestos' }],
  [/^\/api\/contabilidad\/automatizacion/, { PUT: 'Cambió la automatización', POST: 'Ejecutó la automatización' }],
  [/^\/api\/nomina/, { POST: 'Trabajó en nómina', PUT: 'Editó un empleado o una nómina', DELETE: 'Borró en nómina' }],
  [/^\/api\/soporte/, { POST: 'Generó un documento soporte o cambió su numeración', PATCH: 'Anuló o actualizó un documento soporte' }],
  [/^\/api\/adjuntos/, { POST: 'Adjuntó un soporte', DELETE: 'Borró un soporte adjunto' }],
  [/^\/api\/data\/products/, { POST: 'Creó un producto', PUT: 'Editó un producto', DELETE: 'Borró un producto' }],
  [/^\/api\/data\/supplies/, { POST: 'Creó un insumo', PUT: 'Editó un insumo', DELETE: 'Borró un insumo' }],
  [/^\/api\/data\/fixed/, { POST: 'Creó un gasto fijo', PUT: 'Editó un gasto fijo', DELETE: 'Borró un gasto fijo' }],
  [/^\/api\/data\/quotes/, { POST: 'Guardó un cálculo de precio', PUT: 'Editó un cálculo de precio', DELETE: 'Borró un cálculo de precio' }],
  [/^\/api\/data\/estimates/, { POST: 'Guardó una cotización', PUT: 'Editó una cotización', DELETE: 'Borró una cotización' }],
  [/^\/api\/respaldo/, { POST: 'Restauró una copia de seguridad' }],
  [/^\/api\/account\/profile/, { PUT: 'Cambió los datos del negocio' }],
  [/^\/api\/settings/, { PUT: 'Cambió la configuración', POST: 'Cambió la configuración' }],
  [/^\/api\/equipo\/aceptar/, { POST: 'Aceptó la invitación y entró al equipo' }],
  [/^\/api\/equipo/, { POST: 'Cambió el equipo', DELETE: 'Quitó a alguien del equipo' }],
];

/** Texto legible de una acción registrada. */
export function activityLabel(method: string, path: string): string {
  const clean = path.split('?')[0];
  for (const [re, map] of LABELS) if (re.test(clean) && map[method.toUpperCase()]) return map[method.toUpperCase()];
  const verb = { POST: 'Creó o ejecutó', PUT: 'Editó', PATCH: 'Editó', DELETE: 'Borró' }[method.toUpperCase()] ?? method;
  return `${verb} en ${clean.replace(/^\/api\//, '').replace(/\/\d+/g, '').replace(/\//g, ' › ')}`;
}

/** Número del documento afectado si va en la ruta (/api/facturas/12 → 12). */
export function activityRef(path: string): string {
  const m = path.split('?')[0].match(/\/(\d+)(?:\/|$)/);
  return m ? m[1] : '';
}

/** Escrituras que no cambian datos del negocio y no van al historial. */
export const NOT_LOGGED = ['/api/asistente'];
