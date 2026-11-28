-- Public Strength Index with double approval:
-- 1) a support-group representative opts in during registration;
-- 2) the Director approves the verified entry for public display.
-- Public RPCs expose only the approved group name and LGA coverage score.
-- Contact details, office locations, representative data and staff records remain private.

alter table public.support_groups
  add column if not exists public_index_opt_in boolean not null default false,
  add column if not exists public_index_approved boolean not null default false,
  add column if not exists public_index_approved_by uuid references public.profiles(id) on delete set null,
  add column if not exists public_index_approved_at timestamptz;

create or replace function public.guard_public_index_approval()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    if new.public_index_approved then
      raise exception 'A support group cannot publish itself. Director approval is required.';
    end if;
    new.public_index_approved_by := null;
    new.public_index_approved_at := null;
    return new;
  end if;

  if not new.public_index_opt_in or new.status <> 'verified' then
    new.public_index_approved := false;
    new.public_index_approved_by := null;
    new.public_index_approved_at := null;
    return new;
  end if;

  if new.public_index_approved is distinct from old.public_index_approved then
    if new.public_index_approved then
      if public.current_staff_role() is distinct from 'director' then
        raise exception 'Only the Director can approve a group for the public Strength Index.';
      end if;
      if not exists (
        select 1 from public.support_group_coverage c
        where c.support_group_id = new.id
          and c.state = 'Kaduna'
          and c.coverage_level in ('statewide','lga')
      ) then
        raise exception 'Add the group service coverage before publishing it.';
      end if;
      new.public_index_approved_by := (select auth.uid());
      new.public_index_approved_at := now();
    else
      new.public_index_approved_by := null;
      new.public_index_approved_at := null;
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists support_group_public_index_guard on public.support_groups;
create trigger support_group_public_index_guard
before insert or update of status, public_index_opt_in, public_index_approved
on public.support_groups
for each row execute function public.guard_public_index_approval();

create or replace function public.unpublish_group_after_coverage_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  affected_group_id uuid;
begin
  if tg_op = 'DELETE' then
    affected_group_id := old.support_group_id;
  else
    affected_group_id := new.support_group_id;
  end if;
  update public.support_groups
  set public_index_approved = false,
      public_index_approved_by = null,
      public_index_approved_at = null
  where id = affected_group_id and public_index_approved;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;

drop trigger if exists support_group_coverage_unpublish on public.support_group_coverage;
create trigger support_group_coverage_unpublish
after insert or update or delete on public.support_group_coverage
for each row execute function public.unpublish_group_after_coverage_change();

create or replace function public.get_public_strength_summary()
returns table (
  approved_group_count bigint,
  lgas_reached integer,
  lga_total integer,
  reach_percent numeric,
  last_approved_at timestamptz
)
language sql
stable
security definer
set search_path = ''
as $$
  with lga_names(lga) as (
    values
      ('Birnin Gwari'), ('Chikun'), ('Giwa'), ('Igabi'), ('Ikara'), ('Jaba'),
      ('Jema’a'), ('Kachia'), ('Kaduna North'), ('Kaduna South'), ('Kagarko'),
      ('Kajuru'), ('Kaura'), ('Kauru'), ('Kubau'), ('Kudan'), ('Lere'),
      ('Makarfi'), ('Sabon Gari'), ('Sanga'), ('Soba'), ('Zangon Kataf'), ('Zaria')
  ), approved as (
    select g.id, g.public_index_approved_at
    from public.support_groups g
    where g.status = 'verified'
      and g.public_index_opt_in
      and g.public_index_approved
  ), expanded as (
    select a.id as group_id, names.lga
    from approved a
    join public.support_group_coverage c on c.support_group_id = a.id
    cross join lga_names names
    where c.coverage_level = 'statewide' and c.state = 'Kaduna'
    union
    select a.id as group_id, c.lga
    from approved a
    join public.support_group_coverage c on c.support_group_id = a.id
    where c.coverage_level = 'lga' and c.state = 'Kaduna' and c.lga is not null
  )
  select
    (select count(*) from approved),
    (select count(distinct expanded.lga)::integer from expanded),
    23,
    coalesce(round((select count(distinct expanded.lga) * 100.0 / 23 from expanded), 1), 0)::numeric,
    (select max(approved.public_index_approved_at) from approved);
$$;

create or replace function public.get_public_strength_index()
returns table (
  group_name text,
  lgas_covered integer,
  strength_percent numeric
)
language sql
stable
security definer
set search_path = ''
as $$
  with lga_names(lga) as (
    values
      ('Birnin Gwari'), ('Chikun'), ('Giwa'), ('Igabi'), ('Ikara'), ('Jaba'),
      ('Jema’a'), ('Kachia'), ('Kaduna North'), ('Kaduna South'), ('Kagarko'),
      ('Kajuru'), ('Kaura'), ('Kauru'), ('Kubau'), ('Kudan'), ('Lere'),
      ('Makarfi'), ('Sabon Gari'), ('Sanga'), ('Soba'), ('Zangon Kataf'), ('Zaria')
  ), approved as (
    select g.id, g.official_name
    from public.support_groups g
    where g.status = 'verified'
      and g.public_index_opt_in
      and g.public_index_approved
  ), expanded as (
    select a.id as group_id, names.lga
    from approved a
    join public.support_group_coverage c on c.support_group_id = a.id
    cross join lga_names names
    where c.coverage_level = 'statewide' and c.state = 'Kaduna'
    union
    select a.id as group_id, c.lga
    from approved a
    join public.support_group_coverage c on c.support_group_id = a.id
    where c.coverage_level = 'lga' and c.state = 'Kaduna' and c.lga is not null
  )
  select a.official_name,
         count(distinct expanded.lga)::integer,
         round(count(distinct expanded.lga) * 100.0 / 23, 1)::numeric
  from approved a
  left join expanded on expanded.group_id = a.id
  group by a.id, a.official_name
  order by 3 desc, 2 desc, a.official_name asc;
$$;

revoke all on function public.get_public_strength_summary() from public;
revoke all on function public.get_public_strength_index() from public;
grant execute on function public.get_public_strength_summary() to anon, authenticated;
grant execute on function public.get_public_strength_index() to anon, authenticated;

