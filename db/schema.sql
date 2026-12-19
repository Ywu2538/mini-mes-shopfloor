-- MiniMES Shopfloor PostgreSQL 17 Schema
-- Guarantees: completed_qty <= plan_qty CHECK, global UNIQUE finished SN, idempotent report key, Andon status loop.

CREATE TABLE IF NOT EXISTS work_orders (
  order_no       VARCHAR(64) PRIMARY KEY,
  product_name   VARCHAR(160) NOT NULL,
  batch_no       VARCHAR(64) NOT NULL,
  floor          VARCHAR(16) NOT NULL,
  plan_qty       INTEGER NOT NULL CHECK (plan_qty > 0),
  completed_qty  INTEGER NOT NULL DEFAULT 0 CHECK (completed_qty >= 0 AND completed_qty <= plan_qty),
  status         VARCHAR(24) NOT NULL CHECK (status IN ('PLANNED', 'DISPATCHED', 'IN_PROGRESS', 'COMPLETED')),
  station_code   VARCHAR(32),
  operator_name  VARCHAR(64),
  created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS production_reports (
  report_id       VARCHAR(64) PRIMARY KEY,
  order_no        VARCHAR(64) NOT NULL REFERENCES work_orders(order_no),
  process_code    VARCHAR(32) NOT NULL,
  station_code    VARCHAR(32) NOT NULL,
  operator_name   VARCHAR(64) NOT NULL,
  good_qty        INTEGER NOT NULL CHECK (good_qty >= 0),
  defect_qty      INTEGER NOT NULL DEFAULT 0 CHECK (defect_qty >= 0),
  sn              VARCHAR(80),
  idempotency_key VARCHAR(128) UNIQUE,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS finished_sns (
  sn          VARCHAR(80) PRIMARY KEY,
  order_no    VARCHAR(64) NOT NULL REFERENCES work_orders(order_no),
  batch_no    VARCHAR(64) NOT NULL,
  verdict     VARCHAR(16) NOT NULL DEFAULT 'PASS',
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS work_order_materials (
  id              BIGSERIAL PRIMARY KEY,
  order_no        VARCHAR(64) NOT NULL REFERENCES work_orders(order_no),
  material_code   VARCHAR(64) NOT NULL,
  material_name   VARCHAR(160) NOT NULL,
  material_lot    VARCHAR(64) NOT NULL,
  qty             INTEGER NOT NULL CHECK (qty > 0),
  source_order_no VARCHAR(64)
);

CREATE INDEX IF NOT EXISTS idx_wom_material_lot ON work_order_materials (material_lot);

CREATE TABLE IF NOT EXISTS andon_exceptions (
  exc_no       VARCHAR(64) PRIMARY KEY,
  order_no     VARCHAR(64) NOT NULL REFERENCES work_orders(order_no),
  floor        VARCHAR(16) NOT NULL,
  process_code VARCHAR(32) NOT NULL,
  exc_type     VARCHAR(64) NOT NULL,
  qty          INTEGER NOT NULL DEFAULT 0,
  status       VARCHAR(24) NOT NULL CHECK (status IN ('OPEN', 'ACKED', 'IN_PROGRESS', 'CLOSED')),
  reporter     VARCHAR(64) NOT NULL,
  handler      VARCHAR(64),
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
