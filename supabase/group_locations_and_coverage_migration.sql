-- Add physical group locations and service-area coverage as separate concepts.
-- Existing support_groups.lga/ward values remain the group's office locality.
-- Legacy service coverage is intentionally left blank for staff to confirm.

create table if not exists public.support_group_locations (
  id uuid primary key default gen_random_uuid(),
  support_group_id uuid not null references public.support_groups(id) on delete cascade,
  location_type text not null check (location_type in ('head_office','meeting_venue','branch')),
  state text not null default 'Kaduna',
  lga text not null,
  ward text not null default '',
  address_line text not null default '',
  landmark text not null default '',
  is_primary boolean not null default false,
  created_at timestamptz not null default now()
);

create unique index if not exists support_group_one_primary_location
  on public.support_group_locations (support_group_id) where is_primary;
create index if not exists support_group_locations_group_idx
  on public.support_group_locations (support_group_id);

create table if not exists public.support_group_coverage (
  id uuid primary key default gen_random_uuid(),
  support_group_id uuid not null references public.support_groups(id) on delete cascade,
  coverage_level text not null check (coverage_level in ('statewide','lga')),
  state text not null default 'Kaduna',
  lga text,
  created_at timestamptz not null default now(),
  constraint support_group_coverage_scope_check check (
    (coverage_level = 'statewide' and lga is null) or
    (coverage_level = 'lga' and nullif(trim(lga), '') is not null)
  )
);

create unique index if not exists support_group_one_statewide_coverage
  on public.support_group_coverage (support_group_id, state)
  where coverage_level = 'statewide';
create unique index if not exists support_group_unique_lga_coverage
  on public.support_group_coverage (support_group_id, state, lga)
  where coverage_level = 'lga';
create index if not exists support_group_coverage_group_idx
  on public.support_group_coverage (support_group_id);
create index if not exists support_group_coverage_lga_idx
  on public.support_group_coverage (state, lga)
  where coverage_level = 'lga';

-- Preserve the location details already collected by the registration form.
insert into public.support_group_locations
  (support_group_id, location_type, state, lga, ward, address_line, is_primary)
select g.id, 'head_office', coalesce(nullif(g.state, ''), 'Kaduna'), g.lga,
       coalesce(g.ward, ''), coalesce(g.description, ''), true
from public.support_groups g
where not exists (
  select 1 from public.support_group_locations l
  where l.support_group_id = g.id and l.is_primary
);

alter table public.support_group_locations enable row level security;
alter table public.support_group_coverage enable row level security;

grant select, insert, update, delete on public.support_group_locations to authenticated;
grant select, insert, update, delete on public.support_group_coverage to authenticated;

drop policy if exists "Authorised staff read group locations" on public.support_group_locations;
create policy "Authorised staff read group locations" on public.support_group_locations
for select to authenticated using (public.can_access_group_registry());

drop policy if exists "Authorised staff add group locations" on public.support_group_locations;
create policy "Authorised staff add group locations" on public.support_group_locations
for insert to authenticated with check (
  public.can_access_group_registry() and exists (
    select 1 from public.support_groups g
    where g.id = support_group_id
      and (g.created_by = (select auth.uid()) or public.can_manage_directorate())
  )
);

drop policy if exists "Authorised staff update group locations" on public.support_group_locations;
create policy "Authorised staff update group locations" on public.support_group_locations
for update to authenticated using (
  public.can_access_group_registry() and exists (
    select 1 from public.support_groups g
    where g.id = support_group_id
      and (g.created_by = (select auth.uid()) or public.can_manage_directorate())
  )
) with check (
  public.can_access_group_registry() and exists (
    select 1 from public.support_groups g
    where g.id = support_group_id
      and (g.created_by = (select auth.uid()) or public.can_manage_directorate())
  )
);

drop policy if exists "Authorised staff remove group locations" on public.support_group_locations;
create policy "Authorised staff remove group locations" on public.support_group_locations
for delete to authenticated using (
  public.can_access_group_registry() and exists (
    select 1 from public.support_groups g
    where g.id = support_group_id
      and (g.created_by = (select auth.uid()) or public.can_manage_directorate())
  )
);

drop policy if exists "Authorised staff read group coverage" on public.support_group_coverage;
create policy "Authorised staff read group coverage" on public.support_group_coverage
for select to authenticated using (public.can_access_group_registry());

drop policy if exists "Authorised staff add group coverage" on public.support_group_coverage;
create policy "Authorised staff add group coverage" on public.support_group_coverage
for insert to authenticated with check (
  public.can_access_group_registry() and exists (
    select 1 from public.support_groups g
    where g.id = support_group_id
      and (g.created_by = (select auth.uid()) or public.can_manage_directorate())
  )
);

drop policy if exists "Authorised staff update group coverage" on public.support_group_coverage;
create policy "Authorised staff update group coverage" on public.support_group_coverage
for update to authenticated using (
  public.can_access_group_registry() and exists (
    select 1 from public.support_groups g
    where g.id = support_group_id
      and (g.created_by = (select auth.uid()) or public.can_manage_directorate())
  )
) with check (
  public.can_access_group_registry() and exists (
    select 1 from public.support_groups g
    where g.id = support_group_id
      and (g.created_by = (select auth.uid()) or public.can_manage_directorate())
  )
);

drop policy if exists "Authorised staff remove group coverage" on public.support_group_coverage;
create policy "Authorised staff remove group coverage" on public.support_group_coverage
for delete to authenticated using (
  public.can_access_group_registry() and exists (
    select 1 from public.support_groups g
    where g.id = support_group_id
      and (g.created_by = (select auth.uid()) or public.can_manage_directorate())
  )
);

create or replace function public.replace_support_group_coverage(
  p_group_id uuid,
  p_coverage_level text,
  p_state text,
  p_lgas text[]
)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if not public.can_access_group_registry() or not exists (
    select 1 from public.support_groups g
    where g.id = p_group_id
      and (g.created_by = (select auth.uid()) or public.can_manage_directorate())
  ) then
    raise exception 'You are not authorised to update this group coverage.';
  end if;

  if p_coverage_level not in ('statewide','lga') then
    raise exception 'Choose statewide or LGA coverage.';
  end if;
  if p_coverage_level = 'lga' and coalesce(array_length(p_lgas, 1), 0) = 0 then
    raise exception 'Select at least one LGA.';
  end if;

  delete from public.support_group_coverage where support_group_id = p_group_id;
  if p_coverage_level = 'statewide' then
    insert into public.support_group_coverage (support_group_id, coverage_level, state, lga)
    values (p_group_id, 'statewide', p_state, null);
  else
    insert into public.support_group_coverage (support_group_id, coverage_level, state, lga)
    select p_group_id, 'lga', p_state, selected_lga
    from (select distinct trim(selected.lga) as selected_lga from unnest(p_lgas) as selected(lga)) selected
    where selected_lga <> '';
  end if;
end;
$$;

grant execute on function public.replace_support_group_coverage(uuid, text, text, text[]) to authenticated;
