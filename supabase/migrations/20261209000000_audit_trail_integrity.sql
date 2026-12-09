create extension if not exists pgcrypto with schema extensions;

alter table public.audit_logs
  drop constraint audit_logs_action_check;

alter table public.audit_logs
  add constraint audit_logs_action_check
  check (action in ('shared', 'revoked', 'preview', 'download', 'upload', 'login', 'signup'));

alter table public.audit_logs
  add column sequence_id bigint,
  add column previous_hash text,
  add column entry_hash text;

with ordered_logs as (
  select id, row_number() over (order by created_at, id) as sequence_id
  from public.audit_logs
)
update public.audit_logs as log
set sequence_id = ordered_logs.sequence_id
from ordered_logs
where log.id = ordered_logs.id;

create function public.compute_audit_log_hash(
  p_sequence_id bigint,
  p_id uuid,
  p_document_id uuid,
  p_actor_id uuid,
  p_action text,
  p_target_user_id uuid,
  p_created_at timestamptz,
  p_previous_hash text
)
returns text
language sql
immutable
set search_path = ''
as $$
  select pg_catalog.encode(
    extensions.digest(
      pg_catalog.convert_to(
        pg_catalog.jsonb_build_array(
          p_sequence_id,
          p_id,
          p_document_id,
          p_actor_id,
          p_action,
          p_target_user_id,
          pg_catalog.date_part('epoch', p_created_at),
          p_previous_hash
        )::text,
        'UTF8'
      ),
      'sha256'
    ),
    'hex'
  );
$$;

do $$
declare
  v_log record;
  v_previous_hash text := pg_catalog.repeat('0', 64);
  v_entry_hash text;
begin
  for v_log in
    select id, sequence_id, document_id, actor_id, action, target_user_id, created_at
    from public.audit_logs
    order by sequence_id
  loop
    v_entry_hash := public.compute_audit_log_hash(
      v_log.sequence_id,
      v_log.id,
      v_log.document_id,
      v_log.actor_id,
      v_log.action,
      v_log.target_user_id,
      v_log.created_at,
      v_previous_hash
    );

    update public.audit_logs
    set previous_hash = v_previous_hash,
        entry_hash = v_entry_hash
    where id = v_log.id;

    v_previous_hash := v_entry_hash;
  end loop;
end;
$$;

alter table public.audit_logs
  alter column sequence_id set not null,
  alter column previous_hash set not null,
  alter column entry_hash set not null,
  add constraint audit_logs_sequence_id_key unique (sequence_id),
  add constraint audit_logs_previous_hash_format check (previous_hash ~ '^[0-9a-f]{64}$'),
  add constraint audit_logs_entry_hash_format check (entry_hash ~ '^[0-9a-f]{64}$');

create function public.set_audit_log_hash()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_previous_hash text;
begin
  perform pg_catalog.pg_advisory_xact_lock(822601, 1);

  select coalesce(
    (
      select log.entry_hash
      from public.audit_logs as log
      order by log.sequence_id desc
      limit 1
    ),
    pg_catalog.repeat('0', 64)
  )
  into v_previous_hash;

  select coalesce(max(log.sequence_id), 0) + 1
  into new.sequence_id
  from public.audit_logs as log;

  new.previous_hash := v_previous_hash;
  new.entry_hash := public.compute_audit_log_hash(
    new.sequence_id,
    new.id,
    new.document_id,
    new.actor_id,
    new.action,
    new.target_user_id,
    new.created_at,
    new.previous_hash
  );
  return new;
end;
$$;

create trigger audit_logs_hash_before_insert
  before insert on public.audit_logs
  for each row execute function public.set_audit_log_hash();

create function public.reject_audit_log_mutation()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception using
    errcode = '55000',
    message = 'audit logs are append-only';
end;
$$;

create trigger audit_logs_reject_update_delete
  before update or delete on public.audit_logs
  for each row execute function public.reject_audit_log_mutation();

create trigger audit_logs_reject_truncate
  before truncate on public.audit_logs
  for each statement execute function public.reject_audit_log_mutation();

create function public.verify_audit_log_chain()
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_log record;
  v_previous_hash text := pg_catalog.repeat('0', 64);
begin
  for v_log in
    select id, sequence_id, document_id, actor_id, action, target_user_id,
           created_at, previous_hash, entry_hash
    from public.audit_logs
    order by sequence_id
  loop
    if v_log.previous_hash <> v_previous_hash
      or v_log.entry_hash <> public.compute_audit_log_hash(
        v_log.sequence_id,
        v_log.id,
        v_log.document_id,
        v_log.actor_id,
        v_log.action,
        v_log.target_user_id,
        v_log.created_at,
        v_log.previous_hash
      ) then
      return false;
    end if;

    v_previous_hash := v_log.entry_hash;
  end loop;

  return true;
end;
$$;

create function public.record_auth_event(p_action text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor_id uuid := auth.uid();
begin
  if v_actor_id is null or p_action not in ('login', 'signup') then
    raise exception using errcode = '42501', message = 'not authorized';
  end if;

  insert into public.audit_logs (actor_id, action)
  values (v_actor_id, p_action);
end;
$$;

create function public.audit_document_upload()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.audit_logs (document_id, actor_id, action)
  values (new.id, new.owner_id, 'upload');
  return new;
end;
$$;

create trigger documents_audit_after_insert
  after insert on public.documents
  for each row execute function public.audit_document_upload();

drop policy "Owners can read their document audit history" on public.audit_logs;

create policy "Owners and actors can read relevant audit history"
  on public.audit_logs for select to authenticated
  using (
    (
      document_id is not null
      and exists (
        select 1
        from public.documents as document
        where document.id = audit_logs.document_id
          and document.owner_id = (select auth.uid())
      )
    )
    or (
      document_id is null
      and actor_id = (select auth.uid())
    )
  );

revoke all on function public.compute_audit_log_hash(
  bigint, uuid, uuid, uuid, text, uuid, timestamptz, text
) from public, anon, authenticated;
revoke all on function public.set_audit_log_hash() from public, anon, authenticated;
revoke all on function public.reject_audit_log_mutation() from public, anon, authenticated;
revoke all on function public.audit_document_upload() from public, anon, authenticated;
revoke all on function public.verify_audit_log_chain() from public, anon;
revoke all on function public.record_auth_event(text) from public, anon;
revoke insert, update, delete, truncate on public.audit_logs from anon, authenticated;
grant execute on function public.verify_audit_log_chain() to authenticated;
grant execute on function public.record_auth_event(text) to authenticated;
