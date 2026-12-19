-- ============================================================
-- SwissControl: откат шага 2 защиты (вернуть старый открытый доступ)
-- Нужен, только если после setup10.sql приложение у всех перестало работать.
-- Вставьте ВЕСЬ текст в Supabase → SQL Editor → новая вкладка (+) → Run.
-- ============================================================

do $$
declare t text;
begin
  foreach t in array array['machines', 'shift_entries', 'tool_changes', 'drawings', 'staff', 'roster',
                           'attendance', 'batches', 'proposals', 'shift_requests', 'request_replies', 'tools',
                           'users']
  loop
    execute format('drop policy if exists "app access" on public.%I', t);
    execute format('create policy "app access" on public.%I for all to anon using (true) with check (true)', t);
    execute format('grant select, insert, update, delete on public.%I to anon', t);
  end loop;
end $$;

drop policy if exists "app read" on public.app_meta;
create policy "app read" on public.app_meta for select to anon using (true);
grant select on public.app_meta to anon;

update public.app_meta set value = '9' where key = 'schema' and value = '10';

notify pgrst, 'reload schema';
