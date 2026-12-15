-- ============================================================
-- SwissControl: база инструмента (вкладка «Инструмент», версия 1.29)
-- Вставьте ВЕСЬ текст в Supabase → SQL Editor → новая вкладка (+) → Run.
-- Запускать один раз, после setup7.sql. Повторный запуск безопасен.
-- Существующие данные не затрагиваются.
-- ============================================================

-- Один инструмент базы: название + пластина/размер. Где он стоит сейчас — приложение
-- считает само по наладкам станков, сюда это не пишется.
create table if not exists tools (
  id          text primary key,
  name        text not null,          -- «Проходной резец»
  spec        text,                   -- «VCGT 110302», «Ø5.5 мм»
  kind        text,                   -- группа: резец, сверло, метчик…
  note        text,                   -- заметки: поставщик, остаток, где лежит
  updated_at  timestamptz not null default now()
);

alter table tools enable row level security;
drop policy if exists "app access" on tools;
create policy "app access" on tools for all to anon using (true) with check (true);
grant select, insert, update, delete on tools to anon;

insert into app_meta (key, value) values ('schema', '8')
  on conflict (key) do update set value = excluded.value where app_meta.value::int < 8;

notify pgrst, 'reload schema';
