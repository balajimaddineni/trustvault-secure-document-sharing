alter table public.documents
  add column deleted_at timestamptz;

alter table public.audit_logs
  drop constraint audit_logs_action_check;

alter table public.audit_logs
  add constraint audit_logs_action_check
  check (
    action in (
      'shared', 'revoked', 'preview', 'download', 'upload', 'login', 'signup', 'delete'
    )
  );

create or replace function public.can_access_document(p_document_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.documents as document
    where document.id = p_document_id
      and document.deleted_at is null
      and (
        document.owner_id = auth.uid()
        or exists (
          select 1
          from public.document_shares as share
          where share.document_id = document.id
            and share.recipient_id = auth.uid()
            and share.revoked_at is null
            and (share.expires_at is null or share.expires_at > pg_catalog.now())
        )
      )
  );
$$;

drop policy "Owners and download-granted recipients can read stored objects"
  on storage.objects;

create policy "Owners and download-granted recipients can read stored objects"
  on storage.objects for select to authenticated
  using (
    bucket_id = 'documents'
    and exists (
      select 1
      from public.documents as document
      where document.storage_path = storage.objects.name
        and document.deleted_at is null
        and (
          document.owner_id = (select auth.uid())
          or exists (
            select 1
            from public.document_shares as share
            where share.document_id = document.id
              and share.recipient_id = (select auth.uid())
              and share.permission = 'download'
              and share.revoked_at is null
              and (share.expires_at is null or share.expires_at > now())
          )
        )
    )
  );

create function public.delete_document(p_document_id uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor_id uuid := auth.uid();
  v_storage_path text;
  v_deleted_at timestamptz;
begin
  if v_actor_id is null then
    raise exception using errcode = '42501', message = 'not authorized';
  end if;

  select document.storage_path, document.deleted_at
    into v_storage_path, v_deleted_at
  from public.documents as document
  where document.id = p_document_id
    and document.owner_id = v_actor_id
  for update;

  if v_storage_path is null then
    raise exception using errcode = '42501', message = 'not authorized';
  end if;

  if v_deleted_at is null then
    update public.documents
    set deleted_at = pg_catalog.now()
    where id = p_document_id;

    insert into public.audit_logs (document_id, actor_id, action)
    values (p_document_id, v_actor_id, 'delete');
  end if;

  return v_storage_path;
end;
$$;

revoke all on function public.delete_document(uuid) from public, anon;
grant execute on function public.delete_document(uuid) to authenticated;
