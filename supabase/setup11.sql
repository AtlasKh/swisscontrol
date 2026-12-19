-- ============================================================
-- SwissControl v1.40: PIN-коды для входа с компьютера.
-- УЖЕ ВЫПОЛНЕНО в Supabase (миграция user_pins_private, 19.12.2026) — повторно запускать не нужно.
-- Таблица закрыта: читает и пишет только серверная функция notify (серверный ключ).
-- Сам PIN не хранится — только HMAC-отпечаток.
-- ============================================================
create table if not exists public.user_pins (
  id text primary key,                 -- Telegram id человека
  pin_hash text not null,              -- HMAC от PIN (сам PIN не хранится)
  fails int not null default 0,        -- неверные попытки подряд
  locked_until timestamptz,            -- блокировка после 5 ошибок
  updated_at timestamptz not null default now()
);
alter table public.user_pins enable row level security;
revoke all on table public.user_pins from anon, authenticated;
