create table public.documents (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 255),
  storage_path text not null unique,
  mime_type text not null check (
    mime_type in ('application/pdf', 'image/jpeg', 'image/png', 'text/plain')
  ),
  size_bytes bigint not null check (size_bytes between 1 and 26214400),
  created_at timestamptz not null default now(),
  constraint documents_owner_path check (
    split_part(storage_path, '/', 1) = owner_id::text
  )
);

create table public.document_shares (
  id uuid primary key default gen_random_uuid(),
  document_id uuid not null references public.documents (id) on delete cascade,
  recipient_id uuid not null references auth.users (id) on delete cascade,
  recipient_email text not null check (char_length(recipient_email) between 3 and 254),
  permission text not null check (permission in ('view', 'download')),
  expires_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz not null default now(),
  unique (document_id, recipient_id),
  check (expires_at is null or expires_at > created_at)
);

create table public.audit_logs (
  id uuid primary key default gen_random_uuid(),
  document_id uuid references public.documents (id) on delete set null,
  actor_id uuid references auth.users (id) on delete set null,
  action text not null check (
    action in ('shared', 'revoked', 'preview', 'download')
  ),
  target_user_id uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now()
);

create index documents_owner_created_idx
  on public.documents (owner_id, created_at desc);
create index document_shares_recipient_idx
  on public.document_shares (recipient_id, document_id);
create index document_shares_active_idx
  on public.document_shares (document_id, recipient_id)
  where revoked_at is null;
create index audit_logs_document_created_idx
  on public.audit_logs (document_id, created_at desc);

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

alter table public.documents enable row level security;
alter table public.document_shares enable row level security;
alter table public.audit_logs enable row level security;

create policy "Owners and active recipients can read document metadata"
  on public.documents for select to authenticated
  using ((select public.can_access_document(id)));

create policy "Owners can register documents in their own storage folder"
  on public.documents for insert to authenticated
  with check (
    owner_id = (select auth.uid())
    and split_part(storage_path, '/', 1) = (select auth.uid())::text
  );

create policy "Owners and recipients can read their access grants"
  on public.document_shares for select to authenticated
  using (
    recipient_id = (select auth.uid())
    or exists (
      select 1 from public.documents as document
      where document.id = document_shares.document_id
        and document.owner_id = (select auth.uid())
    )
  );

create policy "Owners can read their document audit history"
  on public.audit_logs for select to authenticated
  using (
    exists (
      select 1 from public.documents as document
      where document.id = audit_logs.document_id
        and document.owner_id = (select auth.uid())
    )
  );

revoke all on public.documents, public.document_shares, public.audit_logs
  from anon, authenticated;
grant select, insert on public.documents to authenticated;
grant select on public.document_shares, public.audit_logs to authenticated;

create or replace function public.share_document_with_email(
  p_document_id uuid,
  p_recipient_email text,
  p_permission text,
  p_expires_at timestamptz
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor_id uuid := auth.uid();
  v_recipient_id uuid;
  v_recipient_email text;
  v_share_id uuid;
begin
  if v_actor_id is null then
    raise exception using errcode = '42501', message = 'not authorized';
  end if;

  if p_permission is null or p_permission not in ('view', 'download') then
    raise exception using errcode = '22023', message = 'invalid permission';
  end if;

  if p_expires_at is not null and p_expires_at <= pg_catalog.now() then
    raise exception using errcode = '22023', message = 'expiration must be in the future';
  end if;

  if not exists (
    select 1 from public.documents as document
    where document.id = p_document_id
      and document.owner_id = v_actor_id
  ) then
    raise exception using errcode = '42501', message = 'not authorized';
  end if;

  select account.id, pg_catalog.lower(account.email)
    into v_recipient_id, v_recipient_email
  from auth.users as account
  where pg_catalog.lower(account.email) = pg_catalog.lower(pg_catalog.btrim(p_recipient_email))
    and account.id <> v_actor_id
  limit 1;

  if v_recipient_id is null then
    raise exception using errcode = '22023', message = 'recipient account not found';
  end if;

  insert into public.document_shares (
    document_id, recipient_id, recipient_email, permission, expires_at, revoked_at
  )
  values (
    p_document_id, v_recipient_id, v_recipient_email, p_permission, p_expires_at, null
  )
  on conflict (document_id, recipient_id) do update
    set recipient_email = excluded.recipient_email,
        permission = excluded.permission,
        expires_at = excluded.expires_at,
        revoked_at = null,
        created_at = pg_catalog.now()
  returning id into v_share_id;

  insert into public.audit_logs (document_id, actor_id, action, target_user_id)
  values (p_document_id, v_actor_id, 'shared', v_recipient_id);

  return v_share_id;
end;
$$;

create or replace function public.revoke_document_share(p_share_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor_id uuid := auth.uid();
  v_document_id uuid;
  v_recipient_id uuid;
begin
  if v_actor_id is null then
    raise exception using errcode = '42501', message = 'not authorized';
  end if;

  select share.document_id, share.recipient_id
    into v_document_id, v_recipient_id
  from public.document_shares as share
  join public.documents as document on document.id = share.document_id
  where share.id = p_share_id
    and document.owner_id = v_actor_id
    and share.revoked_at is null
  for update of share;

  if v_document_id is null then
    raise exception using errcode = '42501', message = 'not authorized';
  end if;

  update public.document_shares
  set revoked_at = pg_catalog.now()
  where id = p_share_id;

  insert into public.audit_logs (document_id, actor_id, action, target_user_id)
  values (v_document_id, v_actor_id, 'revoked', v_recipient_id);

  return true;
end;
$$;

create or replace function public.record_document_access(
  p_document_id uuid,
  p_action text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor_id uuid := auth.uid();
  v_owner_id uuid;
  v_permission text;
begin
  if v_actor_id is null or p_action not in ('preview', 'download') then
    raise exception using errcode = '42501', message = 'not authorized';
  end if;

  select document.owner_id into v_owner_id
  from public.documents as document
  where document.id = p_document_id;

  if v_owner_id is null then
    raise exception using errcode = '42501', message = 'not authorized';
  end if;

  if v_owner_id <> v_actor_id then
    select share.permission into v_permission
    from public.document_shares as share
    where share.document_id = p_document_id
      and share.recipient_id = v_actor_id
      and share.revoked_at is null
      and (share.expires_at is null or share.expires_at > pg_catalog.now());

    if v_permission is null
      or (p_action = 'download' and v_permission <> 'download') then
      raise exception using errcode = '42501', message = 'not authorized';
    end if;
  end if;

  insert into public.audit_logs (document_id, actor_id, action)
  values (p_document_id, v_actor_id, p_action);
end;
$$;

revoke all on function public.share_document_with_email(uuid, text, text, timestamptz)
  from public, anon;
revoke all on function public.revoke_document_share(uuid) from public, anon;
revoke all on function public.record_document_access(uuid, text) from public, anon;
revoke all on function public.can_access_document(uuid) from public, anon;
grant execute on function public.can_access_document(uuid) to authenticated;
grant execute on function public.share_document_with_email(uuid, text, text, timestamptz)
  to authenticated;
grant execute on function public.revoke_document_share(uuid) to authenticated;
grant execute on function public.record_document_access(uuid, text) to authenticated;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'documents',
  'documents',
  false,
  26214400,
  array['application/pdf', 'image/jpeg', 'image/png', 'text/plain']
)
on conflict (id) do update
set public = false,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

create policy "Users can upload only to their own document folder"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'documents'
    and split_part(name, '/', 1) = (select auth.uid())::text
  );

create policy "Owners and download-granted recipients can read stored objects"
  on storage.objects for select to authenticated
  using (
    bucket_id = 'documents'
    and exists (
      select 1
      from public.documents as document
      where document.storage_path = storage.objects.name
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
