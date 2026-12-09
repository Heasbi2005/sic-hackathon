-- Private tenant-scoped image storage for recipe drafts and saved recipe sources.
begin;
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('recipe-images', 'recipe-images', false, 5242880, array['image/jpeg','image/png','image/webp'])
on conflict (id) do update set public = false, file_size_limit = 5242880,
  allowed_mime_types = array['image/jpeg','image/png','image/webp'];

drop policy if exists recipe_images_select on storage.objects;
drop policy if exists recipe_images_insert on storage.objects;
drop policy if exists recipe_images_update on storage.objects;
drop policy if exists recipe_images_delete on storage.objects;

create policy recipe_images_select on storage.objects for select to authenticated
  using (bucket_id = 'recipe-images' and (storage.foldername(name))[1] in (select t::text from private.user_tenant_ids() t));
create policy recipe_images_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'recipe-images' and private.can_write(((storage.foldername(name))[1])::uuid));
create policy recipe_images_update on storage.objects for update to authenticated
  using (bucket_id = 'recipe-images' and private.can_write(((storage.foldername(name))[1])::uuid))
  with check (bucket_id = 'recipe-images' and private.can_write(((storage.foldername(name))[1])::uuid));
create policy recipe_images_delete on storage.objects for delete to authenticated
  using (bucket_id = 'recipe-images' and private.can_manage(((storage.foldername(name))[1])::uuid));
commit;
