-- ============================================================
-- SwissControl v1.43: работа на станке по QR-коду и показания счётчика.
-- Supabase -> SQL Editor -> «+» -> вставить ВЕСЬ текст -> Run.
-- Создаёт одну новую таблицу runs. Существующие данные не меняет, повторный запуск безопасен.
-- ============================================================
create table if not exists public.runs (
  id text primary key,
  machine_id text not null,
  who text not null,
  tg_id bigint,
  staff_id text,
  day date not null,                 -- дата, когда началась смена
  shift text not null,               -- day / night
  batch_id text,
  start_count integer not null,      -- показание в начале
  end_count integer,                 -- показание в конце (null — ещё работает)
  parts integer,                     -- сделано за смену
  start_ts timestamptz not null default now(),
  end_ts timestamptz,
  closed_by text,                    -- кто закрыл, если не сам
  entry_id text,                     -- запись в календаре смен
  note text,
  printed_at timestamptz,            -- для принтера: когда напечатан талон
  updated_at timestamptz not null default now()
);
create index if not exists runs_start_ts on public.runs (start_ts);
alter table public.runs enable row level security;
drop policy if exists "staff access" on public.runs;
create policy "staff access" on public.runs for all to authenticated using (public.sc_staff()) with check (public.sc_staff());
revoke all on public.runs from anon;
grant select, insert, update, delete on public.runs to authenticated;

insert into public.app_meta (key, value) values ('schema', '13')
  on conflict (key) do update set value = excluded.value where public.app_meta.value::int < 13;
notify pgrst, 'reload schema';
