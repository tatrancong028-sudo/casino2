-- CORE-T43 — RBAC admin và audit log.
-- Phụ thuộc 001_core.sql (bảng users).
-- Áp dụng sau 001: psql -v ON_ERROR_STOP=1 -f db/schema/002_admin_rbac.sql

BEGIN;

CREATE SCHEMA IF NOT EXISTS casino;
SET search_path TO casino, public;

CREATE TYPE admin_role AS ENUM (
  'SUPER_ADMIN',
  'OPERATOR',
  'CSKH',
  'RISK_ANALYST'
);

CREATE TABLE admin_roles (
  user_id uuid PRIMARY KEY REFERENCES users (id) ON DELETE CASCADE,
  role admin_role NOT NULL,
  assigned_by uuid REFERENCES users (id) ON DELETE SET NULL,
  assigned_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX admin_roles_role_idx ON admin_roles (role);

-- before_value / after_value lưu ảnh chụp trước và sau mỗi thay đổi quản trị.
CREATE TABLE admin_audit_log (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_user_id uuid NOT NULL REFERENCES users (id) ON DELETE RESTRICT,
  actor_role admin_role NOT NULL,
  action varchar(64) NOT NULL,
  resource_type varchar(64) NOT NULL,
  resource_id varchar(128) NOT NULL,
  before_value jsonb,
  after_value jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX admin_audit_log_actor_created_idx
  ON admin_audit_log (actor_user_id, created_at DESC);
CREATE INDEX admin_audit_log_resource_idx
  ON admin_audit_log (resource_type, resource_id, created_at DESC);
CREATE INDEX admin_audit_log_created_idx
  ON admin_audit_log (created_at DESC);

COMMIT;
