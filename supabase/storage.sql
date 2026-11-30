-- Bucket privado para los PDF de dieta. Cada usuario usa la carpeta <su id>/.
-- Ejecuta este script en Supabase > SQL Editor.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('dietas', 'dietas', false, 10485760, array['application/pdf'])
on conflict (id) do update
  set public = false, file_size_limit = 10485760, allowed_mime_types = array['application/pdf'];

drop policy if exists "dietas: ver las propias" on storage.objects;
create policy "dietas: ver las propias" on storage.objects
  for select to authenticated
  using (bucket_id = 'dietas' and (storage.foldername(name))[1] = (select auth.uid())::text);

drop policy if exists "dietas: subir las propias" on storage.objects;
create policy "dietas: subir las propias" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'dietas' and (storage.foldername(name))[1] = (select auth.uid())::text);

drop policy if exists "dietas: borrar las propias" on storage.objects;
create policy "dietas: borrar las propias" on storage.objects
  for delete to authenticated
  using (bucket_id = 'dietas' and (storage.foldername(name))[1] = (select auth.uid())::text);
