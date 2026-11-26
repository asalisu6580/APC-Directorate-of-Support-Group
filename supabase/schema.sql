-- Initial Supabase schema for the Directorate Management System.
-- Operational data is restricted to active staff and protected by Row Level Security.

create extension if not exists pgcrypto;
create type public.staff_role as enum ('director','deputy_director','secretary','vice_secretary','member');
create type public.group_status as enum ('pending_review','verified','returned_for_update');
create type public.task_status as enum ('not_started','in_progress','completed','needs_attention');

create table public.departments (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  description text not null default '',
  deputy_user_id uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text not null default '',
  role public.staff_role not null default 'member',
  department_id uuid references public.departments(id) on delete set null,
  is_active boolean not null default false,
  created_at timestamptz not null default now()
);

create table public.leadership_profiles (
  id uuid primary key default gen_random_uuid(),
  office_title text not null,
  full_name text not null default '',
  biography text not null default '',
  photo_path text,
  sort_order integer not null default 0,
  is_published boolean not null default false,
  updated_at timestamptz not null default now()
);

create table public.support_groups (
  id uuid primary key default gen_random_uuid(),
  registration_number text unique,
  official_name text not null,
  category text not null default '',
  established_on date,
  description text not null default '',
  state text not null default 'Kaduna',
  lga text not null,
  ward text not null default '',
  representative_name text not null,
  representative_role text not null default '',
  other_executives text not null default '',
  official_contact text not null,
  representative_informed boolean not null default false,
  reported_membership integer check (reported_membership is null or reported_membership >= 0),
  verified_membership integer check (verified_membership is null or verified_membership >= 0),
  status public.group_status not null default 'pending_review',
  review_note text not null default '',
  created_by uuid not null references auth.users(id),
  reviewed_by uuid references auth.users(id),
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create sequence public.support_group_ref_seq start 1;
create function public.assign_support_group_ref()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.registration_number is null then
    new.registration_number := 'KDSG-' || to_char(now(), 'YYYY') || '-' || lpad(nextval('public.support_group_ref_seq')::text, 4, '0');
  end if;
  return new;
end;
$$;
create trigger support_group_ref_before_insert before insert on public.support_groups
for each row execute function public.assign_support_group_ref();

create table public.tasks (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  description text not null default '',
  department_id uuid references public.departments(id) on delete set null,
  assigned_to uuid references public.profiles(id) on delete set null,
  created_by uuid not null references public.profiles(id),
  due_date date,
  status public.task_status not null default 'not_started',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.reports (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  department_id uuid references public.departments(id) on delete set null,
  reporting_period text not null default '',
  summary text not null default '',
  attention_items text not null default '',
  submitted_by uuid not null references public.profiles(id),
  created_at timestamptz not null default now()
);

create table public.meetings (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  meeting_date timestamptz,
  secretary_id uuid references public.profiles(id) on delete set null,
  minutes text not null default '',
  decisions text not null default '',
  action_points text not null default '',
  created_by uuid not null references public.profiles(id),
  created_at timestamptz not null default now()
);

create table public.documents (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  category text not null default 'General',
  storage_path text not null,
  uploaded_by uuid not null references public.profiles(id),
  created_at timestamptz not null default now()
);

-- These SECURITY DEFINER helpers only return the caller's approved staff role/scope.
create function public.is_active_staff()
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.is_active);
$$;
create function public.current_staff_role()
returns public.staff_role language sql stable security definer set search_path = '' as $$
  select p.role from public.profiles p where p.id = (select auth.uid()) and p.is_active limit 1;
$$;
create function public.current_department_id()
returns uuid language sql stable security definer set search_path = '' as $$
  select p.department_id from public.profiles p where p.id = (select auth.uid()) and p.is_active limit 1;
$$;
create function public.can_manage_directorate()
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce(public.current_staff_role() in ('director','secretary'), false);
$$;
create function public.can_access_group_registry()
returns boolean language sql stable security definer set search_path = '' as $$
  select public.is_active_staff() and (
    public.can_manage_directorate() or exists (
      select 1 from public.departments d
      where d.id = public.current_department_id() and d.name = 'Support Group Records and Administration'
    )
  );
$$;
create function public.create_staff_profile()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, full_name) values (new.id, coalesce(new.raw_user_meta_data ->> 'full_name', ''))
  on conflict (id) do nothing;
  return new;
end;
$$;
create trigger auth_user_profile_after_insert after insert on auth.users
for each row execute function public.create_staff_profile();

alter table public.departments enable row level security;
alter table public.profiles enable row level security;
alter table public.leadership_profiles enable row level security;
alter table public.support_groups enable row level security;
alter table public.tasks enable row level security;
alter table public.reports enable row level security;
alter table public.meetings enable row level security;
alter table public.documents enable row level security;

revoke all on public.departments, public.profiles, public.leadership_profiles, public.support_groups,
 public.tasks, public.reports, public.meetings, public.documents from anon, authenticated;
grant select, insert, update, delete on public.departments to authenticated;
grant select on public.profiles to authenticated;
grant select on public.leadership_profiles to anon, authenticated;
grant insert, update, delete on public.leadership_profiles to authenticated;
grant select, insert, update, delete on public.support_groups, public.tasks, public.reports, public.meetings, public.documents to authenticated;
grant usage, select on sequence public.support_group_ref_seq to authenticated;
grant execute on function public.is_active_staff(), public.current_staff_role(), public.current_department_id(), public.can_manage_directorate(), public.can_access_group_registry() to anon, authenticated;

create policy "Active staff read departments" on public.departments for select to authenticated using (public.is_active_staff());
create policy "Director and secretary manage departments" on public.departments for all to authenticated using (public.can_manage_directorate()) with check (public.can_manage_directorate());
create policy "Active staff read staff directory" on public.profiles for select to authenticated using (
  public.is_active_staff() and (id = (select auth.uid()) or is_active or public.can_manage_directorate())
);
create policy "Published leadership is public" on public.leadership_profiles for select to anon, authenticated using (is_published or public.is_active_staff());
create policy "Director and secretary manage leadership" on public.leadership_profiles for all to authenticated using (public.can_manage_directorate()) with check (public.can_manage_directorate());

create policy "Authorised staff read support groups" on public.support_groups for select to authenticated using (public.can_access_group_registry());
create policy "Authorised staff create support groups" on public.support_groups for insert to authenticated with check (public.can_access_group_registry() and created_by = (select auth.uid()) and representative_informed);
create policy "Director and secretary review groups" on public.support_groups for update to authenticated using (public.can_manage_directorate()) with check (public.can_manage_directorate());
create policy "Director and secretary delete groups" on public.support_groups for delete to authenticated using (public.can_manage_directorate());

create policy "Staff read assigned tasks" on public.tasks for select to authenticated using (
  public.is_active_staff() and (public.can_manage_directorate() or assigned_to = (select auth.uid()) or department_id = public.current_department_id())
);
create policy "Supervisors create tasks" on public.tasks for insert to authenticated with check (public.is_active_staff() and created_by = (select auth.uid()) and (public.current_staff_role() in ('director','secretary','vice_secretary') or (public.current_staff_role() = 'deputy_director' and department_id = public.current_department_id())));
create policy "Assignee or manager update tasks" on public.tasks for update to authenticated using (
  public.is_active_staff() and (assigned_to = (select auth.uid()) or public.can_manage_directorate())
) with check (public.is_active_staff());
create policy "Managers delete tasks" on public.tasks for delete to authenticated using (public.can_manage_directorate());

create policy "Staff read own or department reports" on public.reports for select to authenticated using (
  public.is_active_staff() and (public.can_manage_directorate() or submitted_by = (select auth.uid()) or department_id = public.current_department_id())
);
create policy "Staff submit own reports" on public.reports for insert to authenticated with check (public.is_active_staff() and submitted_by = (select auth.uid()));
create policy "Authors or managers update reports" on public.reports for update to authenticated using (
  public.is_active_staff() and (submitted_by = (select auth.uid()) or public.can_manage_directorate())
) with check (public.is_active_staff());
create policy "Managers delete reports" on public.reports for delete to authenticated using (public.can_manage_directorate());

create policy "Active staff read meetings" on public.meetings for select to authenticated using (public.is_active_staff());
create policy "Secretariat or director manage meetings" on public.meetings for insert to authenticated with check (
  public.current_staff_role() in ('director','secretary','vice_secretary')
);
create policy "Secretariat or director update meetings" on public.meetings for update to authenticated using (
  public.current_staff_role() in ('director','secretary','vice_secretary')
) with check (public.is_active_staff());
create policy "Director or secretary delete meetings" on public.meetings for delete to authenticated using (public.can_manage_directorate());

create policy "Active staff read document records" on public.documents for select to authenticated using (public.is_active_staff());
create policy "Secretariat or director add document records" on public.documents for insert to authenticated with check (
  public.current_staff_role() in ('director','secretary','vice_secretary') and uploaded_by = (select auth.uid())
);
create policy "Director or secretary update document records" on public.documents for update to authenticated using (public.can_manage_directorate()) with check (public.can_manage_directorate());
create policy "Director or secretary delete document records" on public.documents for delete to authenticated using (public.can_manage_directorate());

insert into public.departments (name, description) values
 ('Support Group Records and Administration','Maintain authorised group records and administrative documentation.'),
 ('Liaison and Interdepartmental Coordination','Coordinate administrative communication and handoffs.'),
 ('Monitoring, Evaluation and Reporting','Track administrative assignments, reporting and follow-up.')
on conflict (name) do nothing;

insert into storage.buckets (id, name, public, file_size_limit)
values ('official-documents','official-documents',false,10485760) on conflict (id) do nothing;
create policy "Active staff read official documents" on storage.objects for select to authenticated
using (bucket_id = 'official-documents' and public.is_active_staff());
create policy "Secretariat or director upload official documents" on storage.objects for insert to authenticated
with check (bucket_id = 'official-documents' and public.current_staff_role() in ('director','secretary','vice_secretary'));
create policy "Director or secretary remove official documents" on storage.objects for delete to authenticated
using (bucket_id = 'official-documents' and public.can_manage_directorate());





