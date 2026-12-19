-- ============================================================
-- SwissControl v1.41: справочник пластин (таблица catalog) + 50 популярных пластин.
-- Читают все допущенные сотрудники, добавляют и меняют — наладчик и админ.
-- УЖЕ ВЫПОЛНЕНО в Supabase (миграция setup12_catalog_inserts, 19.12.2026). Повторный запуск безопасен.
-- ============================================================
create table if not exists public.catalog (
  id text primary key,
  kind text not null,                      -- insert (пластина); позже: drill, mill, tap, engraver, holder
  data jsonb not null default '{}'::jsonb, -- iso, mat (P — сталь, N — цветмет), grp, note
  updated_at timestamptz not null default now()
);
alter table public.catalog enable row level security;
drop policy if exists "catalog read" on public.catalog;
create policy "catalog read" on public.catalog for select to authenticated using (public.sc_staff());
drop policy if exists "catalog write" on public.catalog;
create policy "catalog write" on public.catalog for all to authenticated
  using (public.sc_role() in ('admin', 'setter')) with check (public.sc_role() in ('admin', 'setter'));
revoke all on public.catalog from anon;
grant select, insert, update, delete on public.catalog to authenticated;

insert into public.catalog (id, kind, data) values
('ins-CCMT060202-P','insert','{"iso": "CCMT 060202", "mat": "P", "grp": "turn", "note": ""}'::jsonb),
('ins-CCMT060204-P','insert','{"iso": "CCMT 060204", "mat": "P", "grp": "turn", "note": ""}'::jsonb),
('ins-CCGT060202-N','insert','{"iso": "CCGT 060202", "mat": "N", "grp": "turn", "note": "полированная, острая кромка"}'::jsonb),
('ins-CCGT060204-N','insert','{"iso": "CCGT 060204", "mat": "N", "grp": "turn", "note": "полированная, острая кромка"}'::jsonb),
('ins-CCMT09T304-P','insert','{"iso": "CCMT 09T304", "mat": "P", "grp": "turn", "note": ""}'::jsonb),
('ins-CCMT09T308-P','insert','{"iso": "CCMT 09T308", "mat": "P", "grp": "turn", "note": ""}'::jsonb),
('ins-CCGT09T302-N','insert','{"iso": "CCGT 09T302", "mat": "N", "grp": "turn", "note": "полированная, острая кромка"}'::jsonb),
('ins-CCGT09T304-N','insert','{"iso": "CCGT 09T304", "mat": "N", "grp": "turn", "note": "полированная, острая кромка"}'::jsonb),
('ins-DCMT070202-P','insert','{"iso": "DCMT 070202", "mat": "P", "grp": "turn", "note": ""}'::jsonb),
('ins-DCMT070204-P','insert','{"iso": "DCMT 070204", "mat": "P", "grp": "turn", "note": ""}'::jsonb),
('ins-DCGT070202-N','insert','{"iso": "DCGT 070202", "mat": "N", "grp": "turn", "note": "полированная, острая кромка"}'::jsonb),
('ins-DCMT11T304-P','insert','{"iso": "DCMT 11T304", "mat": "P", "grp": "turn", "note": ""}'::jsonb),
('ins-DCMT11T308-P','insert','{"iso": "DCMT 11T308", "mat": "P", "grp": "turn", "note": ""}'::jsonb),
('ins-DCGT11T302-N','insert','{"iso": "DCGT 11T302", "mat": "N", "grp": "turn", "note": "полированная, острая кромка"}'::jsonb),
('ins-DCGT11T304-N','insert','{"iso": "DCGT 11T304", "mat": "N", "grp": "turn", "note": "полированная, острая кромка"}'::jsonb),
('ins-VCMT110302-P','insert','{"iso": "VCMT 110302", "mat": "P", "grp": "turn", "note": ""}'::jsonb),
('ins-VCMT110304-P','insert','{"iso": "VCMT 110304", "mat": "P", "grp": "turn", "note": ""}'::jsonb),
('ins-VCGT110302-N','insert','{"iso": "VCGT 110302", "mat": "N", "grp": "turn", "note": "полированная, острая кромка"}'::jsonb),
('ins-VCGT110304-N','insert','{"iso": "VCGT 110304", "mat": "N", "grp": "turn", "note": "полированная, острая кромка"}'::jsonb),
('ins-VCMT160404-P','insert','{"iso": "VCMT 160404", "mat": "P", "grp": "turn", "note": ""}'::jsonb),
('ins-VCGT160404-N','insert','{"iso": "VCGT 160404", "mat": "N", "grp": "turn", "note": "полированная, острая кромка"}'::jsonb),
('ins-TCMT090204-P','insert','{"iso": "TCMT 090204", "mat": "P", "grp": "turn", "note": ""}'::jsonb),
('ins-TCGT090202-N','insert','{"iso": "TCGT 090202", "mat": "N", "grp": "turn", "note": "полированная, острая кромка"}'::jsonb),
('ins-TCMT110204-P','insert','{"iso": "TCMT 110204", "mat": "P", "grp": "turn", "note": ""}'::jsonb),
('ins-TCGT110202-N','insert','{"iso": "TCGT 110202", "mat": "N", "grp": "turn", "note": "полированная, острая кромка"}'::jsonb),
('ins-TCMT16T304-P','insert','{"iso": "TCMT 16T304", "mat": "P", "grp": "turn", "note": ""}'::jsonb),
('ins-SCMT09T304-P','insert','{"iso": "SCMT 09T304", "mat": "P", "grp": "turn", "note": ""}'::jsonb),
('ins-WNMG060404-P','insert','{"iso": "WNMG 060404", "mat": "P", "grp": "turn", "note": ""}'::jsonb),
('ins-WNMG080404-P','insert','{"iso": "WNMG 080404", "mat": "P", "grp": "turn", "note": ""}'::jsonb),
('ins-WNMG080408-P','insert','{"iso": "WNMG 080408", "mat": "P", "grp": "turn", "note": ""}'::jsonb),
('ins-CNMG120404-P','insert','{"iso": "CNMG 120404", "mat": "P", "grp": "turn", "note": ""}'::jsonb),
('ins-CNMG120408-P','insert','{"iso": "CNMG 120408", "mat": "P", "grp": "turn", "note": ""}'::jsonb),
('ins-DNMG110404-P','insert','{"iso": "DNMG 110404", "mat": "P", "grp": "turn", "note": ""}'::jsonb),
('ins-DNMG150604-P','insert','{"iso": "DNMG 150604", "mat": "P", "grp": "turn", "note": ""}'::jsonb),
('ins-VNMG160404-P','insert','{"iso": "VNMG 160404", "mat": "P", "grp": "turn", "note": ""}'::jsonb),
('ins-16ER1.0ISO-P','insert','{"iso": "16ER 1.0 ISO", "mat": "P", "grp": "thread", "note": ""}'::jsonb),
('ins-16ER1.5ISO-P','insert','{"iso": "16ER 1.5 ISO", "mat": "P", "grp": "thread", "note": ""}'::jsonb),
('ins-16ER2.0ISO-P','insert','{"iso": "16ER 2.0 ISO", "mat": "P", "grp": "thread", "note": ""}'::jsonb),
('ins-16ERA60-P','insert','{"iso": "16ER A60", "mat": "P", "grp": "thread", "note": "частичный профиль 60°, шаг 0.5–1.5"}'::jsonb),
('ins-16IR1.0ISO-P','insert','{"iso": "16IR 1.0 ISO", "mat": "P", "grp": "thread", "note": ""}'::jsonb),
('ins-16IR1.5ISO-P','insert','{"iso": "16IR 1.5 ISO", "mat": "P", "grp": "thread", "note": ""}'::jsonb),
('ins-MGMN150G-P','insert','{"iso": "MGMN 150-G", "mat": "P", "grp": "groove", "note": ""}'::jsonb),
('ins-MGMN200G-P','insert','{"iso": "MGMN 200-G", "mat": "P", "grp": "groove", "note": ""}'::jsonb),
('ins-MGMN300M-P','insert','{"iso": "MGMN 300-M", "mat": "P", "grp": "groove", "note": ""}'::jsonb),
('ins-MGMN400M-P','insert','{"iso": "MGMN 400-M", "mat": "P", "grp": "groove", "note": ""}'::jsonb),
('ins-MRMN200-P','insert','{"iso": "MRMN 200", "mat": "P", "grp": "groove", "note": "полный радиус R1.0"}'::jsonb),
('ins-MRMN300-P','insert','{"iso": "MRMN 300", "mat": "P", "grp": "groove", "note": "полный радиус R1.5"}'::jsonb),
('ins-WCMX030208-P','insert','{"iso": "WCMX 030208", "mat": "P", "grp": "drill", "note": ""}'::jsonb),
('ins-WCMX040208-P','insert','{"iso": "WCMX 040208", "mat": "P", "grp": "drill", "note": ""}'::jsonb),
('ins-TNMG160404-P','insert','{"iso": "TNMG 160404", "mat": "P", "grp": "turn", "note": ""}'::jsonb)
on conflict (id) do nothing;

insert into public.app_meta (key, value) values ('schema', '12')
  on conflict (key) do update set value = excluded.value where public.app_meta.value::int < 12;
notify pgrst, 'reload schema';
