// Cuenta PUC sugerida a partir de lo que dice el gasto. Puro, sin base de datos: el servidor le suma lo aprendido.

const fold = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');

/** Palabras → cuenta. El orden importa: gana la primera regla que coincide. */
const RULES: [RegExp, string, string][] = [
  [/\b(arriendo|arrendamiento|canon|alquiler)\b/, '512010', 'arriendo'],
  [/\b(energia|luz|enel|codensa|epm energia|electricaribe|air-?e|celsia)\b/, '513530', 'energía'],
  [/\b(acueducto|agua|alcantarillado|aseo publico)\b/, '513525', 'acueducto'],
  [/\b(internet|claro|movistar|tigo|etb|wom|fibra|hosting|dominio|plan de datos|celular)\b|\btelefon/, '513595', 'internet y telefonía'],
  [/\b(envio|envios|servientrega|interrapidisimo|coordinadora|deprisa|mensajeria|domicilio|rappi envio|472)\b/, '513540', 'envíos'],
  [/\b(flete|fletes|acarreo|transporte de mercancia|camion)\b/, '523550', 'fletes'],
  [/\b(publicidad|facebook ads|meta ads|instagram|google ads|tiktok ads|pauta|volantes|pendon|marketing|influencer)/, '523560', 'publicidad'],
  [/\b(comision|comisiones)\b.*\b(wompi|payu|mercado ?pago|bold|stripe|paypal|rappi|plataforma|pasarela|datafono)\b|\b(wompi|payu|mercadopago|bold|datafono)\b/, '529505', 'comisiones de plataformas'],
  [/\b(4x1000|4 x 1000|gmf|gravamen)\b/, '530595', '4x1000'],
  [/\b(cuota de manejo|comision bancaria|comisiones bancarias|bancolombia comision)\b/, '530515', 'comisiones bancarias'],
  [/\b(intereses|interes)\b/, '530520', 'intereses'],
  [/\b(contador|contable|revisor fiscal)\b/, '511030', 'asesoría contable'],
  [/\b(abogado|juridic|notaria)/, '511025', 'asesoría jurídica'],
  [/\b(honorarios|asesoria|consultoria|diseñador|disenador|freelance)\b/, '511095', 'honorarios'],
  [/\b(camara de comercio|registro mercantil|renovacion matricula)\b/, '514010', 'Cámara de Comercio'],
  [/\b(seguro|poliza|soat)\b/, '513095', 'seguros'],
  [/\b(papeleria|fotocopias|impresion|resma|tinta|toner|utiles)\b/, '519530', 'papelería'],
  [/\b(aseo|cafeteria|limpieza|detergente|tinto|cafe para oficina)\b/, '519525', 'aseo y cafetería'],
  [/\b(mantenimiento|reparacion)\b.*\b(computador|portatil|equipo de computo|impresora)\b/, '516020', 'mantenimiento de equipos'],
  [/\b(mantenimiento|reparacion)\b/, '516010', 'mantenimiento'],
  [/\b(hotel|hospedaje|alojamiento|airbnb)\b/, '515505', 'alojamiento'],
  [/\b(tiquete|pasaje|vuelo|avianca|latam|bus intermunicipal|uber|didi|taxi|cabify)\b/, '515520', 'pasajes y transporte'],
  [/\b(industria y comercio|ica)\b/, '511505', 'industria y comercio'],
  [/\b(nomina|sueldo|salario)\b/, '510506', 'sueldos'],
  [/\b(eps|salud)\b.*\b(aporte|planilla)\b|\bplanilla pila\b|\bpila\b/, '510569', 'seguridad social'],
  [/\b(insumo|insumos|materia prima|materiales|tela|carton|cajas|empaque|empaques|cintas|lazos|flores|velas|esencias|resina)\b/, '621005', 'materias primas'],
  [/\b(mercancia|mercancias|inventario|para la venta|reventa|surtido)\b/, '620505', 'mercancía para vender'],
  [/\b(computador|portatil|celular nuevo|impresora nueva|maquina)\b/, '152805', 'equipo (activo)'],
];

export type AccountGuess = { code: string; why: string };

/** Cuenta sugerida solo por las palabras de la descripción (o null si no se reconoce). */
export function guessAccount(description: string): AccountGuess | null {
  const t = fold(description);
  if (!t.trim()) return null;
  for (const [re, code, why] of RULES) if (re.test(t)) return { code, why: `dice «${why}»` };
  return null;
}
