-- Apply once in Supabase SQL Editor before enabling officer portrait uploads.
-- Public portraits are approved public content; only active Directors may manage them.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('leadership-photos', 'leadership-photos', true, 5242880, array['image/jpeg','image/png','image/webp'])
on conflict (id) do update set public = true, file_size_limit = 5242880,
  allowed_mime_types = array['image/jpeg','image/png','image/webp'];

drop policy if exists "Public read leadership portraits" on storage.objects;
create policy "Public read leadership portraits" on storage.objects
for select to anon, authenticated using (bucket_id = 'leadership-photos');

drop policy if exists "Director upload leadership portraits" on storage.objects;
create policy "Director upload leadership portraits" on storage.objects
for insert to authenticated with check (
  bucket_id = 'leadership-photos' and public.is_active_staff()
  and public.current_staff_role() = 'director'
);

drop policy if exists "Director delete leadership portraits" on storage.objects;
create policy "Director delete leadership portraits" on storage.objects
for delete to authenticated using (
  bucket_id = 'leadership-photos' and public.is_active_staff()
  and public.current_staff_role() = 'director'
);

drop policy if exists "Director manages leadership" on public.leadership_profiles;
drop policy if exists "Director and secretary manage leadership" on public.leadership_profiles;
create policy "Director manages leadership" on public.leadership_profiles
for all to authenticated using (public.is_active_staff() and public.current_staff_role() = 'director')
with check (public.is_active_staff() and public.current_staff_role() = 'director');
