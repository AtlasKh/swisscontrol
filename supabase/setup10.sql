-- ============================================================
-- SwissControl: защита базы, шаг 2 из 2 (версия 1.38)
-- Запускать ТОЛЬКО когда у всех открывается v1.38 (внизу экрана «SwissControl · v1.38»).
-- Вставьте ВЕСЬ текст в Supabase → SQL Editor → новая вкладка (+) → Run.
--
-- Что делает: закрывает старый открытый доступ по публичному ключу. После этого
-- данные видят и меняют только люди, которые вошли через Telegram и одобрены админом.
-- У кого осталась старая версия, приложение покажет «нет связи», пока его не обновят.
--
-- Если что-то пошло не так, откатить можно файлом setup10-undo.sql: он вернёт старый доступ.
-- ============================================================

do $$
declare t text;
begin
  foreach t in array array['machines', 'shift_entries', 'tool_changes', 'drawings', 'staff', 'roster',
                           'attendance', 'batches', 'proposals', 'shift_requests', 'request_replies', 'tools',
                           'users', 'app_meta']
  loop
    execute format('drop policy if exists "app access" on public.%I', t);
    execute format('drop policy if exists "app read" on public.%I', t);
    execute format('revoke all on public.%I from anon', t);
  end loop;
end $$;

insert into public.app_meta (key, value) values ('schema', '10')
  on conflict (key) do update set value = excluded.value where public.app_meta.value::int < 10;

notify pgrst, 'reload schema';
