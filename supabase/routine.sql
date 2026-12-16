-- Rutina semanal, eventos sueltos y perfil para el gasto energético.
-- Ejecuta este script en Supabase > SQL Editor > New query (después de schema.sql).
-- Se puede ejecutar varias veces sin romper nada.

-- Datos para el metabolismo basal (Mifflin-St Jeor). El peso sale de body_weights.
create table if not exists public.athlete_profile (
  user_id         uuid primary key default auth.uid() references auth.users on delete cascade,
  sex             text check (sex in ('m','f')),
  birth_year      smallint check (birth_year between 1920 and 2020),
  height_cm       smallint check (height_cm between 120 and 230),
  activity_factor numeric(3,2) not null default 1.35 check (activity_factor between 1.1 and 2),
  adjust_goals    boolean not null default true,  -- ajustar el objetivo de cada día a la rutina
  updated_at      timestamptz not null default now()
);

-- La semana tipo: "lunes 18:00-20:00 gimnasio", "lunes 20:00-21:30 rugby"...
create table if not exists public.routine_blocks (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null default auth.uid() references auth.users on delete cascade,
  weekday    smallint not null check (weekday between 1 and 7),  -- 1 = lunes, 7 = domingo
  start_time time not null,
  end_time   time not null,
  kind       text not null check (kind in ('gym','rugby','partido','carrera','cardio','movilidad','otro')),
  intensity  text not null default 'media' check (intensity in ('suave','media','intensa')),
  title      text not null default '' check (char_length(title) <= 60),
  active     boolean not null default true,
  created_at timestamptz not null default now()
);
create index if not exists routine_blocks_user on public.routine_blocks (user_id, weekday);

-- Cambios en un día concreto: una actividad suelta (partido el sábado a las 16:00)
-- o, con skip_block_id, "este día no hago este bloque de la rutina".
create table if not exists public.calendar_events (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null default auth.uid() references auth.users on delete cascade,
  day           date not null,
  start_time    time,
  end_time      time,
  kind          text check (kind in ('gym','rugby','partido','carrera','cardio','movilidad','otro')),
  intensity     text check (intensity in ('suave','media','intensa')),
  title         text not null default '' check (char_length(title) <= 60),
  skip_block_id uuid references public.routine_blocks on delete cascade,
  created_at    timestamptz not null default now(),
  check (skip_block_id is not null or (start_time is not null and end_time is not null and kind is not null and intensity is not null))
);
create index if not exists calendar_events_user_day on public.calendar_events (user_id, day);

alter table public.athlete_profile enable row level security;
alter table public.routine_blocks  enable row level security;
alter table public.calendar_events enable row level security;

drop policy if exists "athlete_profile: solo el dueño" on public.athlete_profile;
create policy "athlete_profile: solo el dueño" on public.athlete_profile
  for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

drop policy if exists "routine_blocks: solo el dueño" on public.routine_blocks;
create policy "routine_blocks: solo el dueño" on public.routine_blocks
  for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

drop policy if exists "calendar_events: solo el dueño" on public.calendar_events;
create policy "calendar_events: solo el dueño" on public.calendar_events
  for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
