-- ============================================================
-- SwissControl: защита базы, шаг 1 из 2 (версия 1.38)
-- Вставьте ВЕСЬ текст в Supabase → SQL Editor → новая вкладка (+) → Run.
-- Запускать ПОСЛЕ обновления функции notify до версии 1.26 и ДО загрузки index.html v1.38.
-- Повторный запуск безопасен. Данные не меняются.
--
-- Что делает: добавляет доступ «по входу через Telegram». Старый открытый доступ
-- пока остаётся, поэтому люди на старой версии приложения работают как раньше.
-- Закрывает старый доступ отдельный файл setup10.sql (шаг 2).
--
-- Как это работает: приложение получает вход в Supabase, а функция notify, проверив
-- подпись Telegram, записывает в этот вход Telegram ID человека. Изменить эту запись
-- может только сервер. По ней база узнаёт, кто пришёл и какая у него роль в таблице users.
-- ============================================================

-- Telegram ID того, кто сделал запрос (null — вход не привязан)
create or replace function public.sc_tg() returns bigint
language sql stable set search_path = ''
as $$ select nullif(auth.jwt() -> 'app_metadata' ->> 'tg_id', '')::bigint $$;

-- Роль: admin (владелец), setter, operator, manager, qc; pending / blocked / null — нет доступа
create or replace function public.sc_role() returns text
language sql stable security definer set search_path = ''
as $$
  select case
    when public.sc_tg() is null then null
    when public.sc_tg() = 381731875 then 'admin'
    else (select u.role from public.users u where u.id = public.sc_tg()::text)
  end
$$;

-- Допущен к данным цеха
create or replace function public.sc_staff() returns boolean
language sql stable set search_path = ''
as $$ select coalesce(public.sc_role() in ('admin', 'setter', 'operator', 'manager', 'qc'), false) $$;

revoke all on function public.sc_role() from public;
grant execute on function public.sc_tg(), public.sc_role(), public.sc_staff() to authenticated, anon;

-- ---------- данные цеха: всем допущенным сотрудникам ----------
do $$
declare t text;
begin
  foreach t in array array['machines', 'shift_entries', 'tool_changes', 'drawings', 'staff', 'roster',
                           'attendance', 'batches', 'proposals', 'shift_requests', 'request_replies', 'tools']
  loop
    execute format('drop policy if exists "staff access" on public.%I', t);
    execute format('create policy "staff access" on public.%I for all to authenticated using (public.sc_staff()) with check (public.sc_staff())', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
  end loop;
end $$;

-- версия базы: читать может любой вошедший
drop policy if exists "app read auth" on public.app_meta;
create policy "app read auth" on public.app_meta for select to authenticated using (true);
grant select on public.app_meta to authenticated;

-- ---------- пользователи и роли ----------
-- видеть: сотрудники — всех, новичок — только свою заявку
drop policy if exists "users read" on public.users;
create policy "users read" on public.users for select to authenticated
  using (public.sc_staff() or id = public.sc_tg()::text);
-- подать заявку: только за себя и только со статусом «ждёт»; админ — кого угодно
drop policy if exists "users insert" on public.users;
create policy "users insert" on public.users for insert to authenticated
  with check (public.sc_role() = 'admin'
              or (id = public.sc_tg()::text and tg_id = public.sc_tg() and role = 'pending'));
-- менять: админ — всех, остальные — только свою строку (роль защищена триггером ниже)
drop policy if exists "users update" on public.users;
create policy "users update" on public.users for update to authenticated
  using (public.sc_role() = 'admin' or id = public.sc_tg()::text)
  with check (public.sc_role() = 'admin' or id = public.sc_tg()::text);
-- удалять: только админ
drop policy if exists "users delete" on public.users;
create policy "users delete" on public.users for delete to authenticated
  using (public.sc_role() = 'admin');
grant select, insert, update, delete on public.users to authenticated;

-- роль, Telegram ID и номер строки меняет только админ (SQL Editor и сервер — тоже можно)
create or replace function public.sc_users_guard() returns trigger
language plpgsql set search_path = ''
as $$
begin
  if coalesce(auth.role(), '') = 'authenticated' and coalesce(public.sc_role(), '') <> 'admin' then
    if new.role is distinct from old.role or new.tg_id is distinct from old.tg_id or new.id is distinct from old.id then
      raise exception 'менять роль может только админ' using errcode = '42501';
    end if;
  end if;
  return new;
end $$;
drop trigger if exists sc_users_guard on public.users;
create trigger sc_users_guard before update on public.users
  for each row execute function public.sc_users_guard();

insert into public.app_meta (key, value) values ('schema', '9')
  on conflict (key) do update set value = excluded.value where public.app_meta.value::int < 9;

notify pgrst, 'reload schema';
