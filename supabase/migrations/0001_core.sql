-- Core schema (stage 2): profiles, exercise catalog, workouts, sessions, set logs and body weights.
--
-- Every table carries the sync columns:
--   updated_at         client clock, decides conflicts (newest wins, see keep_newest)
--   server_updated_at  server clock, set by trigger, used as the pull cursor
--   deleted_at         logical delete; clients never run DELETE

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text check (char_length(display_name) <= 60),
  locale text check (locale in ('pt-BR', 'en', 'es')),
  weight_unit text not null default 'kg' check (weight_unit in ('kg', 'lb')),
  consent_at timestamptz,
  terms_version text check (char_length(terms_version) <= 20),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  server_updated_at timestamptz not null default clock_timestamp(),
  deleted_at timestamptz
);

create table public.exercises (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid references auth.users (id) on delete cascade, -- null = app catalog
  slug text,
  name text check (char_length(name) <= 80),
  muscle_group text check (char_length(muscle_group) <= 40),
  unit text not null default 'kg' check (unit in ('kg', 's')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  server_updated_at timestamptz not null default clock_timestamp(),
  deleted_at timestamptz
);
create unique index exercises_catalog_slug_key on public.exercises (slug) where owner_id is null;
create index exercises_owner_id_idx on public.exercises (owner_id);

create table public.exercise_translations (
  id uuid primary key default gen_random_uuid(),
  exercise_id uuid not null references public.exercises (id) on delete cascade,
  locale text not null check (locale in ('pt-BR', 'en', 'es')),
  name text not null check (char_length(name) <= 80),
  instructions text check (char_length(instructions) <= 2000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  server_updated_at timestamptz not null default clock_timestamp(),
  deleted_at timestamptz,
  unique (exercise_id, locale)
);

create table public.workouts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 60),
  focus text check (char_length(focus) <= 120),
  weekday smallint check (weekday between 0 and 6),
  location text not null default 'gym' check (location in ('gym', 'home')),
  position integer not null default 0,
  archived boolean not null default false,
  template_code text check (template_code in ('A', 'B', 'C', 'H1', 'H2')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  server_updated_at timestamptz not null default clock_timestamp(),
  deleted_at timestamptz
);
create index workouts_user_id_idx on public.workouts (user_id);

create table public.workout_exercises (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  workout_id uuid not null references public.workouts (id) on delete restrict,
  exercise_id uuid not null references public.exercises (id) on delete restrict,
  sets_count smallint not null check (sets_count between 1 and 20),
  rep_min smallint not null,
  rep_max smallint not null,
  rest_s integer not null check (rest_s between 0 and 3600),
  is_core boolean not null default false,
  substitute_id uuid references public.exercises (id) on delete restrict,
  position integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  server_updated_at timestamptz not null default clock_timestamp(),
  deleted_at timestamptz,
  check (0 <= rep_min and rep_min <= rep_max and rep_max <= 1000)
);
create index workout_exercises_user_id_idx on public.workout_exercises (user_id);
create index workout_exercises_workout_id_idx on public.workout_exercises (workout_id);

create table public.sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  date date not null,
  workout_id uuid references public.workouts (id) on delete restrict,
  mode text not null default 'full' check (mode in ('full', 'short', 'alt')),
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  server_updated_at timestamptz not null default clock_timestamp(),
  deleted_at timestamptz,
  unique (user_id, date)
);

create table public.set_logs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  session_id uuid not null references public.sessions (id) on delete restrict,
  workout_exercise_id uuid not null references public.workout_exercises (id) on delete restrict,
  exercise_id uuid not null references public.exercises (id) on delete restrict, -- the exercise actually done
  set_number smallint not null check (set_number between 1 and 20),
  kg numeric(6, 2) check (kg between 0 and 1000),
  reps integer check (reps between 0 and 1000),
  done boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  server_updated_at timestamptz not null default clock_timestamp(),
  deleted_at timestamptz,
  unique (session_id, workout_exercise_id, exercise_id, set_number)
);
create index set_logs_user_id_idx on public.set_logs (user_id);

create table public.body_weights (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  date date not null,
  kg numeric(6, 2) not null check (kg > 0 and kg <= 1000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  server_updated_at timestamptz not null default clock_timestamp(),
  deleted_at timestamptz,
  unique (user_id, date)
);

-- Pull cursor: rows changed after (server_updated_at, id).
create index profiles_sync_idx on public.profiles (server_updated_at, id);
create index exercises_sync_idx on public.exercises (server_updated_at, id);
create index exercise_translations_sync_idx on public.exercise_translations (server_updated_at, id);
create index workouts_sync_idx on public.workouts (server_updated_at, id);
create index workout_exercises_sync_idx on public.workout_exercises (server_updated_at, id);
create index sessions_sync_idx on public.sessions (server_updated_at, id);
create index set_logs_sync_idx on public.set_logs (server_updated_at, id);
create index body_weights_sync_idx on public.body_weights (server_updated_at, id);

-- ---------------------------------------------------------------------------
-- Trigger functions
-- ---------------------------------------------------------------------------

-- Stamps the server clock on every write, forbids moving a row to another owner and
-- refuses a client clock far in the future (it would win every later conflict).
-- Not a CHECK constraint: now() is not immutable.
create function public.set_server_updated_at() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.updated_at > clock_timestamp() + interval '1 day' then
    raise exception 'updated_at in the future';
  end if;
  if tg_op = 'UPDATE' then
    if to_jsonb(new) ->> 'user_id' is distinct from to_jsonb(old) ->> 'user_id' then
      raise exception 'user_id cannot be changed';
    end if;
    if to_jsonb(new) ->> 'owner_id' is distinct from to_jsonb(old) ->> 'owner_id' then
      raise exception 'owner_id cannot be changed';
    end if;
  end if;
  new.server_updated_at := clock_timestamp();
  return new;
end;
$$;

-- Newest client edit wins: an update carrying an older updated_at is dropped without error.
create function public.keep_newest() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.updated_at < old.updated_at then
    return null;
  end if;
  return new;
end;
$$;

-- Rows may only reference rows of the same user (or the app catalog, for exercises).
-- Security definer so the lookup sees the real owner, not what RLS lets the caller see.
create function public.check_same_owner() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  ref_owner uuid;
begin
  if tg_table_name = 'workout_exercises' then
    select w.user_id into ref_owner from public.workouts w where w.id = new.workout_id;
    if found and ref_owner <> new.user_id then
      raise exception 'foreign row of another user';
    end if;
  elsif tg_table_name = 'sessions' then
    if new.workout_id is not null then
      select w.user_id into ref_owner from public.workouts w where w.id = new.workout_id;
      if found and ref_owner <> new.user_id then
        raise exception 'foreign row of another user';
      end if;
    end if;
  elsif tg_table_name = 'set_logs' then
    select s.user_id into ref_owner from public.sessions s where s.id = new.session_id;
    if found and ref_owner <> new.user_id then
      raise exception 'foreign row of another user';
    end if;
    select we.user_id into ref_owner from public.workout_exercises we where we.id = new.workout_exercise_id;
    if found and ref_owner <> new.user_id then
      raise exception 'foreign row of another user';
    end if;
  end if;

  if tg_table_name in ('workout_exercises', 'set_logs') then
    -- A missing row is left to the foreign key; a null owner_id is the app catalog.
    select e.owner_id into ref_owner from public.exercises e where e.id = new.exercise_id;
    if ref_owner is not null and ref_owner <> new.user_id then
      raise exception 'foreign row of another user';
    end if;
  end if;

  -- Nested ifs: plpgsql resolves new.substitute_id even after a false `and` operand.
  if tg_table_name = 'workout_exercises' then
    if new.substitute_id is not null then
      select e.owner_id into ref_owner from public.exercises e where e.id = new.substitute_id;
      if ref_owner is not null and ref_owner <> new.user_id then
        raise exception 'foreign row of another user';
      end if;
    end if;
  end if;

  return new;
end;
$$;

-- Storage caps. live_cap counts rows without deleted_at; total_cap counts soft-deleted
-- rows too, so an insert and soft-delete loop cannot grow a table forever.
-- Checked when a row is created, revived (deleted_at cleared) or moved to another scope.
-- An insert that will become an update (on conflict (id) do update, the sync upsert)
-- is let through here; its update half is checked as an update.
create function public.enforce_limits() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  scope_col text;
  live_cap integer;
  total_cap integer;
  scope_val uuid;
  existing boolean;
  moved boolean;
  check_live boolean;
  check_total boolean;
  n integer;
begin
  case tg_table_name
    when 'workouts' then scope_col := 'user_id'; live_cap := 30; total_cap := 300;
    when 'exercises' then scope_col := 'owner_id'; live_cap := 300; total_cap := 1000;
    when 'sessions' then scope_col := 'user_id'; live_cap := 4000; total_cap := null;
    when 'body_weights' then scope_col := 'user_id'; live_cap := 4000; total_cap := null;
    when 'set_logs' then scope_col := 'session_id'; live_cap := null; total_cap := 200;
  end case;

  scope_val := (to_jsonb(new) ->> scope_col)::uuid;
  if scope_val is null then
    return new; -- app catalog exercise
  end if;

  if tg_op = 'INSERT' then
    execute format('select exists (select 1 from public.%I where id = $1)', tg_table_name)
      into existing using new.id;
    if existing then
      return new;
    end if;
    check_live := new.deleted_at is null;
    check_total := true;
  else
    moved := scope_val is distinct from (to_jsonb(old) ->> scope_col)::uuid;
    check_live := new.deleted_at is null and (old.deleted_at is not null or moved);
    check_total := moved;
  end if;

  if check_live and live_cap is not null then
    execute format(
      'select count(*) from public.%I where %I = $1 and deleted_at is null and id <> $2',
      tg_table_name, scope_col) into n using scope_val, new.id;
    if n >= live_cap then
      raise exception 'limit reached: %', tg_table_name;
    end if;
  end if;

  if check_total and total_cap is not null then
    execute format(
      'select count(*) from public.%I where %I = $1 and id <> $2',
      tg_table_name, scope_col) into n using scope_val, new.id;
    if n >= total_cap then
      raise exception 'limit reached: %', tg_table_name;
    end if;
  end if;

  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- Triggers. Postgres fires same-event triggers in name order: keep_newest runs
-- first so a stale update is dropped before any other work.
-- ---------------------------------------------------------------------------

do $$
declare
  t text;
begin
  foreach t in array array[
    'profiles', 'exercises', 'exercise_translations', 'workouts',
    'workout_exercises', 'sessions', 'set_logs', 'body_weights'
  ] loop
    execute format(
      'create trigger t10_keep_newest before update on public.%I
         for each row execute function public.keep_newest()', t);
    execute format(
      'create trigger t90_set_server_updated_at before insert or update on public.%I
         for each row execute function public.set_server_updated_at()', t);
  end loop;

  foreach t in array array['workout_exercises', 'sessions', 'set_logs'] loop
    execute format(
      'create trigger t20_check_same_owner before insert or update on public.%I
         for each row execute function public.check_same_owner()', t);
  end loop;

  foreach t in array array['workouts', 'exercises', 'sessions', 'set_logs', 'body_weights'] loop
    execute format(
      'create trigger t30_enforce_limits before insert or update on public.%I
         for each row execute function public.enforce_limits()', t);
  end loop;
end;
$$;

-- ---------------------------------------------------------------------------
-- Row level security. No DELETE policy and no DELETE grant: clients delete by
-- setting deleted_at.
-- ---------------------------------------------------------------------------

alter table public.profiles enable row level security;
alter table public.exercises enable row level security;
alter table public.exercise_translations enable row level security;
alter table public.workouts enable row level security;
alter table public.workout_exercises enable row level security;
alter table public.sessions enable row level security;
alter table public.set_logs enable row level security;
alter table public.body_weights enable row level security;

revoke all on
  public.profiles, public.exercises, public.exercise_translations, public.workouts,
  public.workout_exercises, public.sessions, public.set_logs, public.body_weights
from anon, authenticated;

grant select, insert, update on
  public.profiles, public.exercises, public.workouts,
  public.workout_exercises, public.sessions, public.set_logs, public.body_weights
to authenticated;
grant select on public.exercise_translations to authenticated;

create policy profiles_select on public.profiles for select to authenticated
  using (id = (select auth.uid()));
create policy profiles_insert on public.profiles for insert to authenticated
  with check (id = (select auth.uid()));
create policy profiles_update on public.profiles for update to authenticated
  using (id = (select auth.uid())) with check (id = (select auth.uid()));

create policy exercises_select on public.exercises for select to authenticated
  using (owner_id is null or owner_id = (select auth.uid()));
create policy exercises_insert on public.exercises for insert to authenticated
  with check (owner_id = (select auth.uid()));
create policy exercises_update on public.exercises for update to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));

create policy exercise_translations_select on public.exercise_translations for select to authenticated
  using (true);

do $$
declare
  t text;
begin
  foreach t in array array['workouts', 'workout_exercises', 'sessions', 'set_logs', 'body_weights'] loop
    execute format(
      'create policy %1$s_select on public.%1$I for select to authenticated
         using (user_id = (select auth.uid()))', t);
    execute format(
      'create policy %1$s_insert on public.%1$I for insert to authenticated
         with check (user_id = (select auth.uid()))', t);
    execute format(
      'create policy %1$s_update on public.%1$I for update to authenticated
         using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()))', t);
  end loop;
end;
$$;
