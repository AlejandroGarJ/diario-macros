-- Peso diario en ayunas. Ejecuta este script en Supabase > SQL Editor > New query
-- (después de schema.sql). Se puede ejecutar varias veces sin romper nada.

-- Un peso por usuario y día: guardar otra vez el mismo día lo sustituye.
create table if not exists public.body_weights (
  user_id    uuid not null default auth.uid() references auth.users on delete cascade,
  day        date not null,
  weight_kg  numeric(5,2) not null check (weight_kg between 20 and 400),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, day)
);

alter table public.body_weights enable row level security;

drop policy if exists "body_weights: solo el dueño" on public.body_weights;
create policy "body_weights: solo el dueño" on public.body_weights
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

-- Una fila por día con el peso y los totales de lo que comiste: el dataset listo
-- para analizar (la app lo exporta a CSV). security_invoker hace que la vista
-- respete el RLS de las tablas, así que cada usuario solo ve sus días.
-- Los días sin comida apuntada tienen los macros a null (no es lo mismo que 0 kcal).
create or replace view public.daily_log with (security_invoker = true) as
with food as (
  select user_id, day,
         sum(kcal)::int    as kcal,
         sum(protein)::int as protein_g,
         sum(carbs)::int   as carbs_g,
         sum(fat)::int     as fat_g,
         count(*)::int     as items,
         (count(*) filter (where kcal = 0 and protein = 0 and carbs = 0 and fat = 0))::int as items_without_macros
  from public.food_items
  group by user_id, day
)
select coalesce(f.user_id, w.user_id) as user_id,
       coalesce(f.day, w.day)         as day,
       w.weight_kg,
       f.kcal, f.protein_g, f.carbs_g, f.fat_g,
       coalesce(f.items, 0)                as items,
       coalesce(f.items_without_macros, 0) as items_without_macros
from food f
full join public.body_weights w on w.user_id = f.user_id and w.day = f.day;

grant select on public.daily_log to authenticated;
