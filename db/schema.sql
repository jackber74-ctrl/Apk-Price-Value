-- Esquema de Apk Price Value. Se puede ejecutar varias veces sin romper nada.

CREATE TABLE IF NOT EXISTS users (
  id            SERIAL PRIMARY KEY,
  email         TEXT NOT NULL UNIQUE,
  name          TEXT NOT NULL DEFAULT '',
  password_hash TEXT NOT NULL,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Configuración del negocio (una fila por usuario)
CREATE TABLE IF NOT EXISTS settings (
  user_id          INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  business_name    TEXT NOT NULL DEFAULT 'Mi emprendimiento',
  iva_responsable  BOOLEAN NOT NULL DEFAULT false,
  iva_rate         NUMERIC NOT NULL DEFAULT 0.19,
  margin           NUMERIC NOT NULL DEFAULT 0.30,
  commission       NUMERIC NOT NULL DEFAULT 0.03,
  round_to         NUMERIC NOT NULL DEFAULT 500,
  fixed_method     TEXT NOT NULL DEFAULT 'unidad',
  min_wage         NUMERIC NOT NULL DEFAULT 1750905,
  transport_aid    NUMERIC NOT NULL DEFAULT 249095,
  hours_month      NUMERIC NOT NULL DEFAULT 210,
  productive_pct   NUMERIC NOT NULL DEFAULT 0.85,
  exonerated       BOOLEAN NOT NULL DEFAULT false
);

CREATE TABLE IF NOT EXISTS suppliers (
  id         SERIAL PRIMARY KEY,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name       TEXT NOT NULL,
  url        TEXT NOT NULL DEFAULT '',
  phone      TEXT NOT NULL DEFAULT '',
  city       TEXT NOT NULL DEFAULT '',
  notes      TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Insumos, materiales y mercancía
CREATE TABLE IF NOT EXISTS supplies (
  id           SERIAL PRIMARY KEY,
  user_id      INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name         TEXT NOT NULL,
  category     TEXT NOT NULL DEFAULT '',
  supplier_id  INTEGER REFERENCES suppliers(id) ON DELETE SET NULL,
  presentation TEXT NOT NULL DEFAULT '',
  qty          NUMERIC NOT NULL DEFAULT 1,
  unit         TEXT NOT NULL DEFAULT 'und',
  price        NUMERIC NOT NULL DEFAULT 0,
  iva_pct      NUMERIC NOT NULL DEFAULT 0,
  waste_pct    NUMERIC NOT NULL DEFAULT 0,
  url          TEXT NOT NULL DEFAULT '',
  price_date   DATE NOT NULL DEFAULT CURRENT_DATE
);

-- Precios alternativos de un insumo en otros proveedores (comparador)
CREATE TABLE IF NOT EXISTS supply_quotes (
  id          SERIAL PRIMARY KEY,
  user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  supply_id   INTEGER NOT NULL REFERENCES supplies(id) ON DELETE CASCADE,
  supplier    TEXT NOT NULL DEFAULT '',
  price       NUMERIC NOT NULL DEFAULT 0,
  qty         NUMERIC NOT NULL DEFAULT 1,
  url         TEXT NOT NULL DEFAULT '',
  quote_date  DATE NOT NULL DEFAULT CURRENT_DATE
);

CREATE TABLE IF NOT EXISTS fixed_costs (
  id         SERIAL PRIMARY KEY,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name       TEXT NOT NULL,
  category   TEXT NOT NULL DEFAULT '',
  amount     NUMERIC NOT NULL DEFAULT 0,
  frequency  TEXT NOT NULL DEFAULT 'Mensual',
  mandatory  BOOLEAN NOT NULL DEFAULT false
);

CREATE TABLE IF NOT EXISTS workers (
  id         SERIAL PRIMARY KEY,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name       TEXT NOT NULL,
  contract   TEXT NOT NULL DEFAULT 'Contrato laboral',
  direct     BOOLEAN NOT NULL DEFAULT true,
  salary     NUMERIC NOT NULL DEFAULT 0,
  arl_class  TEXT NOT NULL DEFAULT 'I',
  hours      NUMERIC
);

CREATE TABLE IF NOT EXISTS equipment (
  id           SERIAL PRIMARY KEY,
  user_id      INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name         TEXT NOT NULL,
  cost         NUMERIC NOT NULL DEFAULT 0,
  life_years   NUMERIC NOT NULL DEFAULT 5,
  residual     NUMERIC NOT NULL DEFAULT 0,
  maint_year   NUMERIC NOT NULL DEFAULT 0,
  charge       TEXT NOT NULL DEFAULT 'Como gasto fijo',
  hours_month  NUMERIC NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS products (
  id               SERIAL PRIMARY KEY,
  user_id          INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name             TEXT NOT NULL,
  kind             TEXT NOT NULL DEFAULT 'Producto',
  category         TEXT NOT NULL DEFAULT '',
  units_month      NUMERIC NOT NULL DEFAULT 0,
  other_var_cost   NUMERIC NOT NULL DEFAULT 0,
  margin           NUMERIC,
  commission       NUMERIC,
  iva_pct          NUMERIC,
  current_price    NUMERIC,
  competitor_price NUMERIC
);

-- Receta: qué insumos lleva cada producto
CREATE TABLE IF NOT EXISTS recipe_items (
  id         SERIAL PRIMARY KEY,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  supply_id  INTEGER NOT NULL REFERENCES supplies(id) ON DELETE CASCADE,
  qty        NUMERIC NOT NULL DEFAULT 0
);

-- Procesos: minutos de cada persona y de cada equipo por producto
CREATE TABLE IF NOT EXISTS process_steps (
  id           SERIAL PRIMARY KEY,
  user_id      INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  product_id   INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  step         TEXT NOT NULL DEFAULT '',
  worker_id    INTEGER REFERENCES workers(id) ON DELETE SET NULL,
  minutes      NUMERIC NOT NULL DEFAULT 0,
  equipment_id INTEGER REFERENCES equipment(id) ON DELETE SET NULL,
  equip_minutes NUMERIC NOT NULL DEFAULT 0
);

-- Cotizaciones guardadas desde el modo Simple
CREATE TABLE IF NOT EXISTS quotes (
  id         SERIAL PRIMARY KEY,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name       TEXT NOT NULL,
  data       JSONB NOT NULL,
  price      NUMERIC NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_supplies_user ON supplies(user_id);
CREATE INDEX IF NOT EXISTS idx_products_user ON products(user_id);
CREATE INDEX IF NOT EXISTS idx_fixed_user ON fixed_costs(user_id);
CREATE INDEX IF NOT EXISTS idx_recipe_product ON recipe_items(product_id);
CREATE INDEX IF NOT EXISTS idx_steps_product ON process_steps(product_id);
CREATE INDEX IF NOT EXISTS idx_quotes_user ON quotes(user_id);

-- ---------- Aceptación de términos e inicio de sesión social ----------
-- Los usuarios que entran con TikTok no tienen correo, y los que entran con Google o Facebook no
-- tienen contraseña, por eso estas dos columnas aceptan vacío.
ALTER TABLE users ALTER COLUMN email DROP NOT NULL;
ALTER TABLE users ALTER COLUMN password_hash DROP NOT NULL;
ALTER TABLE users ADD COLUMN IF NOT EXISTS email_verified BOOLEAN NOT NULL DEFAULT false;
-- Prueba de la autorización previa, expresa e informada (Ley 1581 de 2012, art. 9)
ALTER TABLE users ADD COLUMN IF NOT EXISTS accepted_terms_at TIMESTAMPTZ;
ALTER TABLE users ADD COLUMN IF NOT EXISTS terms_version TEXT;

CREATE TABLE IF NOT EXISTS identities (
  id               SERIAL PRIMARY KEY,
  user_id          INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  provider         TEXT NOT NULL,
  provider_user_id TEXT NOT NULL,
  email            TEXT,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (provider, provider_user_id)
);
CREATE INDEX IF NOT EXISTS idx_identities_user ON identities(user_id);

-- ---------- Cotizador ----------
CREATE TABLE IF NOT EXISTS customers (
  id         SERIAL PRIMARY KEY,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name       TEXT NOT NULL,
  doc        TEXT NOT NULL DEFAULT '',
  email      TEXT NOT NULL DEFAULT '',
  phone      TEXT NOT NULL DEFAULT '',
  address    TEXT NOT NULL DEFAULT '',
  notes      TEXT NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS estimates (
  id           SERIAL PRIMARY KEY,
  user_id      INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  customer_id  INTEGER REFERENCES customers(id) ON DELETE SET NULL,
  number       TEXT NOT NULL DEFAULT '',
  title        TEXT NOT NULL DEFAULT '',
  status       TEXT NOT NULL DEFAULT 'Borrador',
  issue_date   DATE NOT NULL DEFAULT CURRENT_DATE,
  valid_days   NUMERIC NOT NULL DEFAULT 15,
  items        JSONB NOT NULL DEFAULT '[]',
  discount_pct NUMERIC NOT NULL DEFAULT 0,
  iva_pct      NUMERIC NOT NULL DEFAULT 0,
  notes        TEXT NOT NULL DEFAULT '',
  total        NUMERIC NOT NULL DEFAULT 0,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_customers_user ON customers(user_id);
CREATE INDEX IF NOT EXISTS idx_estimates_user ON estimates(user_id);

-- ---------- Logo y datos del negocio (salen en las cotizaciones) ----------
ALTER TABLE users ADD COLUMN IF NOT EXISTS logo TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS brand_color TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS biz_nit TEXT NOT NULL DEFAULT '';
ALTER TABLE users ADD COLUMN IF NOT EXISTS biz_phone TEXT NOT NULL DEFAULT '';
ALTER TABLE users ADD COLUMN IF NOT EXISTS biz_email TEXT NOT NULL DEFAULT '';
ALTER TABLE users ADD COLUMN IF NOT EXISTS biz_address TEXT NOT NULL DEFAULT '';

-- ---------- Planes ----------
-- La primera vez que se crean estas columnas, todos los usuarios que ya existían quedan con el plan máximo de por vida.
-- Los que se registren después empiezan en Free.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'users' AND column_name = 'plan') THEN
    ALTER TABLE users ADD COLUMN plan TEXT NOT NULL DEFAULT 'free';
    ALTER TABLE users ADD COLUMN plan_period TEXT;
    ALTER TABLE users ADD COLUMN plan_expires_at TIMESTAMPTZ;
    ALTER TABLE users ADD COLUMN plan_lifetime BOOLEAN NOT NULL DEFAULT false;
    UPDATE users SET plan = 'max', plan_lifetime = true;
  END IF;
END $$;

-- ---------- Pagos (Mercado Pago) ----------
-- payment_id único: así un aviso repetido del webhook no suma el plan dos veces.
CREATE TABLE IF NOT EXISTS payments (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  provider TEXT NOT NULL DEFAULT 'mercadopago',
  payment_id TEXT NOT NULL UNIQUE,
  plan TEXT NOT NULL,
  period TEXT NOT NULL,
  amount NUMERIC,
  currency TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_payments_user ON payments(user_id);

-- ---------- Suscripciones con cobro automático (PayU Pagos recurrentes) ----------
-- No se guardan datos de tarjeta: PayU guarda la tarjeta y aquí solo quedan sus identificadores.
CREATE TABLE IF NOT EXISTS subscriptions (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  provider TEXT NOT NULL DEFAULT 'payu',
  external_id TEXT NOT NULL UNIQUE,
  customer_id TEXT,
  plan TEXT NOT NULL,
  period TEXT NOT NULL,
  amount NUMERIC NOT NULL,
  currency TEXT NOT NULL,
  card_last4 TEXT,
  status TEXT NOT NULL DEFAULT 'active',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  canceled_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_subscriptions_user ON subscriptions(user_id);
-- Cliente de Rapyd de cada persona (para su cobro automático).
ALTER TABLE users ADD COLUMN IF NOT EXISTS rapyd_customer TEXT;
CREATE INDEX IF NOT EXISTS idx_subscriptions_customer ON subscriptions(customer_id);
-- Ids que Rapyd asignó al producto y a cada plan de cobro automático.
CREATE TABLE IF NOT EXISTS rapyd_refs (
  code TEXT PRIMARY KEY,
  rapyd_id TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ---------- Factura electrónica (DIAN) desde el cotizador ----------
-- Datos del comprador que pide la DIAN.
ALTER TABLE customers ADD COLUMN IF NOT EXISTS doc_type TEXT NOT NULL DEFAULT 'CC';
ALTER TABLE customers ADD COLUMN IF NOT EXISTS person_type TEXT NOT NULL DEFAULT 'natural';
ALTER TABLE customers ADD COLUMN IF NOT EXISTS iva_responsable BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE customers ADD COLUMN IF NOT EXISTS municipality_id TEXT NOT NULL DEFAULT '';
ALTER TABLE customers ADD COLUMN IF NOT EXISTS city TEXT NOT NULL DEFAULT '';
-- Conexión de cada usuario con su proveedor tecnológico. Las claves van cifradas (src/lib/secret-box.ts).
CREATE TABLE IF NOT EXISTS einvoice_settings (
  user_id            INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  provider           TEXT NOT NULL DEFAULT 'factus',
  sandbox            BOOLEAN NOT NULL DEFAULT true,
  client_id          TEXT NOT NULL DEFAULT '',
  client_secret      TEXT NOT NULL DEFAULT '',
  username           TEXT NOT NULL DEFAULT '',
  password           TEXT NOT NULL DEFAULT '',
  numbering_range_id TEXT NOT NULL DEFAULT '',
  iva_responsable    BOOLEAN NOT NULL DEFAULT false,
  updated_at         TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS invoices (
  id          SERIAL PRIMARY KEY,
  user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  estimate_id INTEGER REFERENCES estimates(id) ON DELETE SET NULL,
  customer_id INTEGER REFERENCES customers(id) ON DELETE SET NULL,
  provider    TEXT NOT NULL DEFAULT 'factus',
  sandbox     BOOLEAN NOT NULL DEFAULT true,
  status      TEXT NOT NULL DEFAULT 'pending', -- pending | issued | error
  number      TEXT NOT NULL DEFAULT '',
  cufe        TEXT NOT NULL DEFAULT '',
  qr_url      TEXT NOT NULL DEFAULT '',
  public_url  TEXT NOT NULL DEFAULT '',
  total       NUMERIC NOT NULL DEFAULT 0,
  request     JSONB,
  response    JSONB,
  error       TEXT NOT NULL DEFAULT '',
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_invoices_user ON invoices(user_id);
-- Una cotización solo se factura una vez en producción (también bloquea el doble clic).
CREATE UNIQUE INDEX IF NOT EXISTS uq_invoices_estimate_real ON invoices(estimate_id) WHERE NOT sandbox AND status IN ('pending', 'issued');
-- Enlaces de un solo uso para restablecer la contraseña. Solo se guarda el hash del token.
CREATE TABLE IF NOT EXISTS password_resets (
  id         SERIAL PRIMARY KEY,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TIMESTAMPTZ NOT NULL,
  used_at    TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_password_resets_user ON password_resets(user_id);

-- ---------- Facturación simple (factura de venta en papel o PDF, no electrónica) ----------
-- Configuración de cada persona: prefijo, siguiente consecutivo, régimen de IVA y resolución de la DIAN (si la tiene).
ALTER TABLE users ADD COLUMN IF NOT EXISTS inv_prefix TEXT NOT NULL DEFAULT 'FV';
ALTER TABLE users ADD COLUMN IF NOT EXISTS inv_next INTEGER NOT NULL DEFAULT 1;
ALTER TABLE users ADD COLUMN IF NOT EXISTS inv_regime TEXT NOT NULL DEFAULT 'no_responsable';
ALTER TABLE users ADD COLUMN IF NOT EXISTS inv_iva_rate NUMERIC NOT NULL DEFAULT 19;
ALTER TABLE users ADD COLUMN IF NOT EXISTS inv_resolution TEXT NOT NULL DEFAULT '';
ALTER TABLE users ADD COLUMN IF NOT EXISTS inv_footer TEXT NOT NULL DEFAULT 'Gracias por su preferencia.';
-- Una factura emitida no se edita ni se borra (solo se marca pagada o se anula), para no dejar huecos en el consecutivo.
-- Los datos del vendedor y del comprador se copian al emitir, para que la factura no cambie si luego se editan.
CREATE TABLE IF NOT EXISTS sales_invoices (
  id            SERIAL PRIMARY KEY,
  user_id       INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  estimate_id   INTEGER REFERENCES estimates(id) ON DELETE SET NULL,
  customer_id   INTEGER REFERENCES customers(id) ON DELETE SET NULL,
  customer      JSONB NOT NULL DEFAULT '{}',
  seller        JSONB NOT NULL DEFAULT '{}',
  prefix        TEXT NOT NULL DEFAULT '',
  seq           INTEGER NOT NULL,
  number        TEXT NOT NULL,
  issue_date    DATE NOT NULL DEFAULT CURRENT_DATE,
  due_date      DATE NOT NULL DEFAULT CURRENT_DATE,
  payment_form  TEXT NOT NULL DEFAULT 'Contado',
  payment_means TEXT NOT NULL DEFAULT 'Efectivo',
  items         JSONB NOT NULL DEFAULT '[]',
  discount_pct  NUMERIC NOT NULL DEFAULT 0,
  iva_pct       NUMERIC NOT NULL DEFAULT 0,
  subtotal      NUMERIC NOT NULL DEFAULT 0,
  discount      NUMERIC NOT NULL DEFAULT 0,
  iva           NUMERIC NOT NULL DEFAULT 0,
  total         NUMERIC NOT NULL DEFAULT 0,
  paid          NUMERIC NOT NULL DEFAULT 0,
  notes         TEXT NOT NULL DEFAULT '',
  status        TEXT NOT NULL DEFAULT 'Emitida', -- Emitida | Pagada | Anulada
  void_reason   TEXT NOT NULL DEFAULT '',
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (user_id, prefix, seq)
);
ALTER TABLE sales_invoices ADD COLUMN IF NOT EXISTS paid NUMERIC NOT NULL DEFAULT 0;
-- Factura electrónica hecha a mano en el Facturador Gratuito de la DIAN a partir de esta factura simple.
ALTER TABLE sales_invoices ADD COLUMN IF NOT EXISTS dian_number TEXT NOT NULL DEFAULT '';
ALTER TABLE sales_invoices ADD COLUMN IF NOT EXISTS dian_cufe TEXT NOT NULL DEFAULT '';
ALTER TABLE sales_invoices ADD COLUMN IF NOT EXISTS dian_date DATE;
CREATE INDEX IF NOT EXISTS idx_sales_invoices_user ON sales_invoices(user_id);

-- ---------- Contabilidad (partida doble, PUC colombiano) ----------
-- Plan de cuentas de cada persona. Se llena con el PUC base la primera vez y luego es editable.
-- nature: D (débito) o C (crédito). Solo las cuentas auxiliares (postable) reciben movimientos.
CREATE TABLE IF NOT EXISTS acc_accounts (
  id            SERIAL PRIMARY KEY,
  user_id       INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  code          TEXT NOT NULL,
  name          TEXT NOT NULL,
  nature        TEXT NOT NULL DEFAULT 'D',
  postable      BOOLEAN NOT NULL DEFAULT false,
  needs_third   BOOLEAN NOT NULL DEFAULT false,
  active        BOOLEAN NOT NULL DEFAULT true,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (user_id, code)
);
-- Terceros: clientes, proveedores, empleados, entidades.
CREATE TABLE IF NOT EXISTS acc_thirds (
  id         SERIAL PRIMARY KEY,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  doc_type   TEXT NOT NULL DEFAULT 'CC',
  doc        TEXT NOT NULL DEFAULT '',
  name       TEXT NOT NULL,
  kind       TEXT NOT NULL DEFAULT 'Cliente',
  email      TEXT NOT NULL DEFAULT '',
  phone      TEXT NOT NULL DEFAULT '',
  address    TEXT NOT NULL DEFAULT '',
  city       TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_acc_thirds_user ON acc_thirds(user_id);
CREATE TABLE IF NOT EXISTS acc_cost_centers (
  id         SERIAL PRIMARY KEY,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  code       TEXT NOT NULL DEFAULT '',
  name       TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_acc_cc_user ON acc_cost_centers(user_id);
-- Comprobantes contables. Numeración propia por tipo (CC1, CE1, FV1...).
-- source/source_ref: de dónde salió (manual, factura, pago, importado) para no contabilizar dos veces lo mismo.
CREATE TABLE IF NOT EXISTS acc_entries (
  id          SERIAL PRIMARY KEY,
  user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  type        TEXT NOT NULL DEFAULT 'CC',
  seq         INTEGER NOT NULL,
  entry_date  DATE NOT NULL DEFAULT CURRENT_DATE,
  description TEXT NOT NULL DEFAULT '',
  third_id    INTEGER REFERENCES acc_thirds(id) ON DELETE SET NULL,
  source      TEXT NOT NULL DEFAULT 'manual',
  source_ref  TEXT,
  total       NUMERIC NOT NULL DEFAULT 0,
  status      TEXT NOT NULL DEFAULT 'Contabilizado', -- Contabilizado | Anulado
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (user_id, type, seq)
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_acc_entries_source ON acc_entries(user_id, source, source_ref) WHERE source_ref IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_acc_entries_date ON acc_entries(user_id, entry_date);
CREATE TABLE IF NOT EXISTS acc_lines (
  id             SERIAL PRIMARY KEY,
  entry_id       INTEGER NOT NULL REFERENCES acc_entries(id) ON DELETE CASCADE,
  account_code   TEXT NOT NULL,
  third_id       INTEGER REFERENCES acc_thirds(id) ON DELETE SET NULL,
  cost_center_id INTEGER REFERENCES acc_cost_centers(id) ON DELETE SET NULL,
  description    TEXT NOT NULL DEFAULT '',
  debit          NUMERIC NOT NULL DEFAULT 0,
  credit         NUMERIC NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_acc_lines_entry ON acc_lines(entry_id);
CREATE INDEX IF NOT EXISTS idx_acc_lines_account ON acc_lines(account_code);
-- Cuentas que usa la contabilización automática de facturas (JSON editable en Contabilidad > Automatización).
ALTER TABLE users ADD COLUMN IF NOT EXISTS acc_settings JSONB NOT NULL DEFAULT '{}';
-- Tipo de persona del tercero (define tarifas de retención): juridica | natural_declarante | natural_no_declarante
ALTER TABLE acc_thirds ADD COLUMN IF NOT EXISTS person_type TEXT NOT NULL DEFAULT 'natural_declarante';
-- Compras y gastos (cuentas por pagar). total = lo que se le debe al proveedor después de retenciones.
CREATE TABLE IF NOT EXISTS acc_purchases (
  id          SERIAL PRIMARY KEY,
  user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  third_id    INTEGER REFERENCES acc_thirds(id) ON DELETE SET NULL,
  number      TEXT NOT NULL DEFAULT '',
  doc_date    DATE NOT NULL DEFAULT CURRENT_DATE,
  due_date    DATE NOT NULL DEFAULT CURRENT_DATE,
  lines       JSONB NOT NULL DEFAULT '[]',
  subtotal    NUMERIC NOT NULL DEFAULT 0,
  iva         NUMERIC NOT NULL DEFAULT 0,
  retefuente  NUMERIC NOT NULL DEFAULT 0,
  reteiva     NUMERIC NOT NULL DEFAULT 0,
  reteica     NUMERIC NOT NULL DEFAULT 0,
  total       NUMERIC NOT NULL DEFAULT 0,
  paid        NUMERIC NOT NULL DEFAULT 0,
  status      TEXT NOT NULL DEFAULT 'Pendiente', -- Pendiente | Pagada | Anulada
  entry_id    INTEGER REFERENCES acc_entries(id) ON DELETE SET NULL,
  notes       TEXT NOT NULL DEFAULT '',
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_acc_purchases_user ON acc_purchases(user_id, doc_date);
-- Bancos: movimientos importados de los extractos y reglas de contabilización automática.
CREATE TABLE IF NOT EXISTS acc_rules (
  id             SERIAL PRIMARY KEY,
  user_id        INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name           TEXT NOT NULL DEFAULT '',
  match_text     TEXT NOT NULL DEFAULT '',          -- palabras separadas por | (basta con que aparezca una)
  direction      TEXT NOT NULL DEFAULT 'ambas',     -- entrada | salida | ambas
  min_amount     NUMERIC,
  max_amount     NUMERIC,
  account_code   TEXT NOT NULL DEFAULT '',
  third_id       INTEGER REFERENCES acc_thirds(id) ON DELETE SET NULL,
  cost_center_id INTEGER REFERENCES acc_cost_centers(id) ON DELETE SET NULL,
  auto           BOOLEAN NOT NULL DEFAULT false,    -- contabilizar sin preguntar al importar
  active         BOOLEAN NOT NULL DEFAULT true,
  times_used     INTEGER NOT NULL DEFAULT 0,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_acc_rules_user ON acc_rules(user_id);
CREATE TABLE IF NOT EXISTS acc_bank_lines (
  id             SERIAL PRIMARY KEY,
  user_id        INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  account_code   TEXT NOT NULL,
  line_date      DATE NOT NULL,
  description    TEXT NOT NULL DEFAULT '',
  reference      TEXT NOT NULL DEFAULT '',
  amount         NUMERIC NOT NULL,                  -- positivo entra plata, negativo sale
  status         TEXT NOT NULL DEFAULT 'pendiente', -- pendiente | conciliado | ignorado
  entry_id       INTEGER REFERENCES acc_entries(id) ON DELETE SET NULL,
  match_line_id  INTEGER REFERENCES acc_lines(id) ON DELETE SET NULL,
  rule_id        INTEGER REFERENCES acc_rules(id) ON DELETE SET NULL,
  hash           TEXT NOT NULL,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (user_id, hash)
);
CREATE INDEX IF NOT EXISTS idx_acc_bank_user ON acc_bank_lines(user_id, account_code, line_date);
-- Comprobantes recurrentes (arriendo, nómina, depreciación…): se contabilizan solos en cada fecha.
CREATE TABLE IF NOT EXISTS acc_recurring (
  id          SERIAL PRIMARY KEY,
  user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name        TEXT NOT NULL,
  type        TEXT NOT NULL DEFAULT 'CC',
  third_id    INTEGER REFERENCES acc_thirds(id) ON DELETE SET NULL,
  lines       JSONB NOT NULL DEFAULT '[]',
  frequency   TEXT NOT NULL DEFAULT 'mensual', -- semanal | quincenal | mensual | bimestral | trimestral | semestral | anual
  next_date   DATE NOT NULL,
  end_date    DATE,
  auto        BOOLEAN NOT NULL DEFAULT true,    -- false: solo recuerda, no contabiliza
  active      BOOLEAN NOT NULL DEFAULT true,
  last_run    DATE,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_acc_recurring_user ON acc_recurring(user_id);
-- Vencimientos tributarios y otros (IVA, retención, ICA, renta, nómina…).
CREATE TABLE IF NOT EXISTS acc_obligations (
  id           SERIAL PRIMARY KEY,
  user_id      INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind         TEXT NOT NULL DEFAULT 'otro', -- iva | retefuente | ica | renta | otro
  name         TEXT NOT NULL,
  period_from  DATE,
  period_to    DATE,
  due_date     DATE NOT NULL,
  done         BOOLEAN NOT NULL DEFAULT false,
  notes        TEXT NOT NULL DEFAULT '',
  reminded_at  DATE,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_acc_obl_unique ON acc_obligations(user_id, kind, period_from, period_to) WHERE period_from IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_acc_obl_user ON acc_obligations(user_id, due_date);
-- Informes que llegan solos al correo.
CREATE TABLE IF NOT EXISTS acc_schedules (
  id          SERIAL PRIMARY KEY,
  user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  email       TEXT NOT NULL,
  reports     TEXT NOT NULL DEFAULT 'resultados,general', -- ids separados por coma
  frequency   TEXT NOT NULL DEFAULT 'mensual',          -- semanal | mensual
  reminders   BOOLEAN NOT NULL DEFAULT true,            -- incluir vencimientos próximos
  active      BOOLEAN NOT NULL DEFAULT true,
  last_sent   DATE,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
-- API: tokens personales (se guarda solo el hash) y webhooks.
CREATE TABLE IF NOT EXISTS acc_api_tokens (
  id          SERIAL PRIMARY KEY,
  user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name        TEXT NOT NULL DEFAULT '',
  prefix      TEXT NOT NULL,
  token_hash  TEXT NOT NULL UNIQUE,
  last_used   TIMESTAMPTZ,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS acc_webhooks (
  id          SERIAL PRIMARY KEY,
  user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  url         TEXT NOT NULL,
  secret      TEXT NOT NULL,
  active      BOOLEAN NOT NULL DEFAULT true,
  last_status TEXT NOT NULL DEFAULT '',
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ---------- Inventario (kárdex con costo promedio ponderado) ----------
CREATE TABLE IF NOT EXISTS acc_items (
  id           SERIAL PRIMARY KEY,
  user_id      INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  code         TEXT NOT NULL DEFAULT '',
  name         TEXT NOT NULL,
  unit         TEXT NOT NULL DEFAULT 'und',
  inv_account  TEXT NOT NULL DEFAULT '143505',
  cost_account TEXT NOT NULL DEFAULT '613595',
  min_stock    NUMERIC(14,4) NOT NULL DEFAULT 0,
  active       BOOLEAN NOT NULL DEFAULT true,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_acc_items_name ON acc_items(user_id, lower(name));
-- Cada entrada (+) o salida (−). total = qty × costo unitario; el saldo y el promedio salen de sumar los movimientos.
CREATE TABLE IF NOT EXISTS acc_stock_moves (
  id          SERIAL PRIMARY KEY,
  user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  item_id     INTEGER NOT NULL REFERENCES acc_items(id) ON DELETE CASCADE,
  move_date   DATE NOT NULL,
  qty         NUMERIC(14,4) NOT NULL,
  unit_cost   NUMERIC(16,4) NOT NULL DEFAULT 0,
  total       NUMERIC(16,2) NOT NULL DEFAULT 0,
  source      TEXT NOT NULL DEFAULT 'manual', -- manual | compra | factura | factura-anulada
  source_ref  TEXT,
  description TEXT NOT NULL DEFAULT '',
  entry_id    INTEGER REFERENCES acc_entries(id) ON DELETE SET NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_acc_stock_moves_item ON acc_stock_moves(user_id, item_id, move_date, id);
-- ---------- Numeración alfanumérica A0000 … Z9999 (cotizaciones y facturas) ----------
-- Cada cuenta tiene su propio rango para facturas y otro para cotizaciones. Se guarda el índice del siguiente
-- número: 0 = A0000, 26 = A0026, 10000 = B0000. Las facturas y cotizaciones que ya existían conservan su número.
-- La primera vez, si la cuenta ya numeraba facturas con una sola letra (p. ej. prefijo A, siguiente 26), sigue desde ahí (A0026).
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'users' AND column_name = 'inv_range_next') THEN
    ALTER TABLE users ADD COLUMN inv_range_next INTEGER NOT NULL DEFAULT 0;
    UPDATE users SET inv_range_next = (ascii(inv_prefix) - 65) * 10000 + inv_next
      WHERE inv_prefix ~ '^[A-Z]$' AND inv_next BETWEEN 0 AND 9999;
  END IF;
END $$;
ALTER TABLE users ADD COLUMN IF NOT EXISTS est_range_next INTEGER NOT NULL DEFAULT 0;

-- ---------- Módulos vinculados (directorio único, inventario conectado, importaciones sin duplicar) ----------
-- Un mismo cliente o proveedor es una sola persona en el cotizador, la facturación y la contabilidad.
ALTER TABLE acc_thirds ADD COLUMN IF NOT EXISTS customer_id INTEGER REFERENCES customers(id) ON DELETE SET NULL;
ALTER TABLE acc_thirds ADD COLUMN IF NOT EXISTS supplier_id INTEGER REFERENCES suppliers(id) ON DELETE SET NULL;
CREATE UNIQUE INDEX IF NOT EXISTS uq_acc_thirds_customer ON acc_thirds(customer_id) WHERE customer_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS uq_acc_thirds_supplier ON acc_thirds(supplier_id) WHERE supplier_id IS NOT NULL;
-- Quien se borra en un módulo no se vuelve a crear allí al sincronizar.
ALTER TABLE acc_thirds ADD COLUMN IF NOT EXISTS skip_customer BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE acc_thirds ADD COLUMN IF NOT EXISTS skip_supplier BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE customers ADD COLUMN IF NOT EXISTS skip_third BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE suppliers ADD COLUMN IF NOT EXISTS skip_third BOOLEAN NOT NULL DEFAULT false;
-- Productos e insumos de la calculadora conectados al inventario.
ALTER TABLE acc_items ADD COLUMN IF NOT EXISTS product_id INTEGER REFERENCES products(id) ON DELETE SET NULL;
ALTER TABLE acc_items ADD COLUMN IF NOT EXISTS supply_id INTEGER REFERENCES supplies(id) ON DELETE SET NULL;

-- ---------- Cobros: cómo le pagan al negocio (cuentas, Nequi, llave Bre-B); sale en los recordatorios de cobro.
ALTER TABLE users ADD COLUMN IF NOT EXISTS biz_pay_info TEXT NOT NULL DEFAULT '';

-- Cierre de mes: período bloqueado y pasos marcados a mano por mes ({"2026-11": ["ventas", …]}).
ALTER TABLE users ADD COLUMN IF NOT EXISTS acc_locked_until DATE;
ALTER TABLE users ADD COLUMN IF NOT EXISTS acc_close_marks JSONB NOT NULL DEFAULT '{}';

-- Panel y alertas ----------
-- Historial de precios de cada insumo: se guarda un registro cada vez que el precio cambia (para avisar cuando sube).
CREATE TABLE IF NOT EXISTS supply_price_history (
  id          SERIAL PRIMARY KEY,
  user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  supply_id   INTEGER NOT NULL REFERENCES supplies(id) ON DELETE CASCADE,
  old_price   NUMERIC NOT NULL,
  new_price   NUMERIC NOT NULL,
  changed_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_supply_price_history ON supply_price_history(user_id, supply_id, changed_at);

-- Acceso de solo lectura para el contador: enlace con token (se guarda solo el hash), con vencimiento.
CREATE TABLE IF NOT EXISTS acc_shares (
  id          SERIAL PRIMARY KEY,
  user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name        TEXT NOT NULL DEFAULT '',
  token_hash  TEXT NOT NULL UNIQUE,
  expires_at  TIMESTAMPTZ NOT NULL,
  revoked     BOOLEAN NOT NULL DEFAULT false,
  last_used   TIMESTAMPTZ,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_acc_shares_user ON acc_shares(user_id);

-- Punto de venta: cierres de caja diarios (lo esperado por medio de pago contra lo contado).
CREATE TABLE IF NOT EXISTS pos_closings (
  id          SERIAL PRIMARY KEY,
  user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  close_date  DATE NOT NULL,
  expected    JSONB NOT NULL DEFAULT '{}',
  cash_start  NUMERIC NOT NULL DEFAULT 0,
  cash_counted NUMERIC NOT NULL DEFAULT 0,
  difference  NUMERIC NOT NULL DEFAULT 0,
  notes       TEXT NOT NULL DEFAULT '',
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_pos_closings_user ON pos_closings(user_id, close_date);

-- Equipo: otras personas trabajan en el negocio del dueño con un rol (admin, contador, vendedor).
CREATE TABLE IF NOT EXISTS team_members (
  id          SERIAL PRIMARY KEY,
  owner_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  member_id   INTEGER REFERENCES users(id) ON DELETE CASCADE,
  name        TEXT NOT NULL DEFAULT '',
  role        TEXT NOT NULL DEFAULT 'vendedor',
  token_hash  TEXT UNIQUE,
  revoked     BOOLEAN NOT NULL DEFAULT false,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  accepted_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_team_owner ON team_members(owner_id);
CREATE INDEX IF NOT EXISTS idx_team_member ON team_members(member_id);
-- Historial de cambios: quién hizo qué y cuándo (lo llena requireUser en cada escritura).
CREATE TABLE IF NOT EXISTS activity_log (
  id         BIGSERIAL PRIMARY KEY,
  owner_id   INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  actor_id   INTEGER REFERENCES users(id) ON DELETE SET NULL,
  method     TEXT NOT NULL,
  path       TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_activity_owner ON activity_log(owner_id, created_at DESC);

-- Soportes adjuntos (foto o PDF de la factura de compra, recibos, extractos). Se guardan en la base para no depender de otro servicio.
CREATE TABLE IF NOT EXISTS attachments (
  id          SERIAL PRIMARY KEY,
  user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  doc_type    TEXT NOT NULL,
  doc_id      INTEGER NOT NULL,
  name        TEXT NOT NULL,
  mime        TEXT NOT NULL,
  size        INTEGER NOT NULL,
  data        BYTEA NOT NULL,
  uploaded_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_attachments_doc ON attachments(user_id, doc_type, doc_id);

-- Nómina: empleados, liquidaciones por período (las líneas quedan guardadas en JSON) y su asiento contable.
CREATE TABLE IF NOT EXISTS employees (
  id          SERIAL PRIMARY KEY,
  user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name        TEXT NOT NULL,
  doc_type    TEXT NOT NULL DEFAULT 'CC',
  doc         TEXT NOT NULL DEFAULT '',
  position    TEXT NOT NULL DEFAULT '',
  salary      NUMERIC NOT NULL DEFAULT 0,
  integral    BOOLEAN NOT NULL DEFAULT false,
  start_date  DATE,
  end_date    DATE,
  arl_class   INTEGER NOT NULL DEFAULT 1,
  eps         TEXT NOT NULL DEFAULT '',
  afp         TEXT NOT NULL DEFAULT '',
  arl         TEXT NOT NULL DEFAULT '',
  ccf         TEXT NOT NULL DEFAULT '',
  phone       TEXT NOT NULL DEFAULT '',
  email       TEXT NOT NULL DEFAULT '',
  bank_account TEXT NOT NULL DEFAULT '',
  active      BOOLEAN NOT NULL DEFAULT true,
  third_id    INTEGER REFERENCES acc_thirds(id) ON DELETE SET NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_employees_user ON employees(user_id);
CREATE TABLE IF NOT EXISTS payroll_runs (
  id           SERIAL PRIMARY KEY,
  user_id      INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  period_start DATE NOT NULL,
  period_end   DATE NOT NULL,
  kind         TEXT NOT NULL DEFAULT 'Mensual',
  status       TEXT NOT NULL DEFAULT 'Borrador',
  lines        JSONB NOT NULL DEFAULT '[]',
  totals       JSONB NOT NULL DEFAULT '{}',
  entry_id     INTEGER,
  notes        TEXT NOT NULL DEFAULT '',
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_payroll_user ON payroll_runs(user_id, period_end);
ALTER TABLE users ADD COLUMN IF NOT EXISTS payroll_settings JSONB NOT NULL DEFAULT '{}';

-- Documento soporte en compras a quienes no facturan (persona natural no obligada). Sale de una compra ya registrada; no vuelve a contabilizar.
CREATE TABLE IF NOT EXISTS support_docs (
  id          SERIAL PRIMARY KEY,
  user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  purchase_id INTEGER REFERENCES acc_purchases(id) ON DELETE SET NULL,
  seq         INTEGER NOT NULL,
  number      TEXT NOT NULL,
  issue_date  DATE NOT NULL DEFAULT CURRENT_DATE,
  seller      JSONB NOT NULL DEFAULT '{}',
  buyer       JSONB NOT NULL DEFAULT '{}',
  lines       JSONB NOT NULL DEFAULT '[]',
  subtotal    NUMERIC NOT NULL DEFAULT 0,
  retefuente  NUMERIC NOT NULL DEFAULT 0,
  reteiva     NUMERIC NOT NULL DEFAULT 0,
  reteica     NUMERIC NOT NULL DEFAULT 0,
  total       NUMERIC NOT NULL DEFAULT 0,
  status      TEXT NOT NULL DEFAULT 'Emitido',
  dian_cuds   TEXT NOT NULL DEFAULT '',
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_support_docs_number ON support_docs(user_id, number);
CREATE UNIQUE INDEX IF NOT EXISTS idx_support_docs_purchase ON support_docs(user_id, purchase_id) WHERE status <> 'Anulado';
ALTER TABLE users ADD COLUMN IF NOT EXISTS ds_config JSONB NOT NULL DEFAULT '{}';
-- Factura electrónica emitida desde una factura de Facturación (no solo desde una cotización).
ALTER TABLE invoices ADD COLUMN IF NOT EXISTS sales_invoice_id INTEGER REFERENCES sales_invoices(id) ON DELETE SET NULL;
CREATE UNIQUE INDEX IF NOT EXISTS uq_invoices_sales_real ON invoices(sales_invoice_id) WHERE NOT sandbox AND status IN ('pending', 'issued') AND sales_invoice_id IS NOT NULL;
ALTER TABLE payroll_runs ADD COLUMN IF NOT EXISTS cune JSONB NOT NULL DEFAULT '{}';

-- Asistente con IA: cuántas preguntas hace cada negocio por día (para el límite diario).
CREATE TABLE IF NOT EXISTS ai_usage (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  day     DATE NOT NULL,
  n       INTEGER NOT NULL DEFAULT 0,
  input_tokens  INTEGER NOT NULL DEFAULT 0,
  output_tokens INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (user_id, day)
);
