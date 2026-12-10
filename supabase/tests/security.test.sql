begin;

create extension if not exists pgtap with schema extensions;

select plan(34);

insert into auth.users (
  id, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at, role, aud
)
values
  (
    '10000000-0000-4000-8000-000000000001',
    'owner@example.test',
    '',
    now(),
    '{"provider":"email","providers":["email"]}',
    '{}',
    now(),
    now(),
    'authenticated',
    'authenticated'
  ),
  (
    '10000000-0000-4000-8000-000000000002',
    'viewer@example.test',
    '',
    now(),
    '{"provider":"email","providers":["email"]}',
    '{}',
    now(),
    now(),
    'authenticated',
    'authenticated'
  ),
  (
    '10000000-0000-4000-8000-000000000003',
    'other@example.test',
    '',
    now(),
    '{"provider":"email","providers":["email"]}',
    '{}',
    now(),
    now(),
    'authenticated',
    'authenticated'
  );

insert into public.documents (
  id, owner_id, name, storage_path, mime_type, size_bytes
)
values
  (
    '20000000-0000-4000-8000-000000000001',
    '10000000-0000-4000-8000-000000000001',
    'shared.pdf',
    '10000000-0000-4000-8000-000000000001/shared-object',
    'application/pdf',
    128
  ),
  (
    '20000000-0000-4000-8000-000000000002',
    '10000000-0000-4000-8000-000000000003',
    'private.pdf',
    '10000000-0000-4000-8000-000000000003/private-object',
    'application/pdf',
    128
  );

insert into public.document_shares (
  id, document_id, recipient_id, recipient_email, permission
)
values (
  '30000000-0000-4000-8000-000000000001',
  '20000000-0000-4000-8000-000000000001',
  '10000000-0000-4000-8000-000000000002',
  'viewer@example.test',
  'view'
);

insert into storage.objects (bucket_id, name, metadata)
values (
  'documents',
  '10000000-0000-4000-8000-000000000001/shared-object',
  '{"mimetype":"application/pdf","size":128}'
);

set local role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000002', true);
select set_config(
  'request.jwt.claims',
  '{"sub":"10000000-0000-4000-8000-000000000002","role":"authenticated"}',
  true
);

select is(
  (select count(*)::integer from public.documents
   where id = '20000000-0000-4000-8000-000000000002'),
  0,
  'changing the document ID does not expose another user''s private document'
);

select is(
  (
    select count(*)::integer
    from storage.objects
    where bucket_id = 'documents'
      and name = '10000000-0000-4000-8000-000000000001/shared-object'
  ),
  0,
  'a view-only recipient cannot directly read the stored object'
);

select is(
  (select count(*)::integer from public.documents
   where id = '20000000-0000-4000-8000-000000000001'),
  1,
  'an active recipient can read shared document metadata'
);

select throws_ok(
  $$ select public.record_document_access(
       '20000000-0000-4000-8000-000000000001', 'download'
     ) $$,
  '42501',
  'not authorized',
  'a view-only recipient cannot download a document'
);

select throws_ok(
  $$ select public.share_document_with_email(
       '20000000-0000-4000-8000-000000000001',
       'other@example.test',
       'view',
       null
     ) $$,
  '42501',
  'not authorized',
  'a non-owner cannot grant access to a document'
);

select throws_ok(
  $$ select public.revoke_document_share(
       '30000000-0000-4000-8000-000000000001'
     ) $$,
  '42501',
  'not authorized',
  'a non-owner cannot revoke access to a document'
);

reset role;
set local role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', true);
select set_config(
  'request.jwt.claims',
  '{"sub":"10000000-0000-4000-8000-000000000001","role":"authenticated"}',
  true
);

select lives_ok(
  $$ select public.share_document_with_email(
       '20000000-0000-4000-8000-000000000001',
       'viewer@example.test',
       'view',
       null
     ) $$,
  'the owner can share a document'
);

select is(
  (
    select count(*)::integer
    from public.audit_logs
    where document_id = '20000000-0000-4000-8000-000000000001'
      and actor_id = '10000000-0000-4000-8000-000000000001'
      and target_user_id = '10000000-0000-4000-8000-000000000002'
      and action = 'shared'
  ),
  1,
  'sharing writes exactly one correctly attributed audit event'
);

reset role;
set local role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000002', true);
select set_config(
  'request.jwt.claims',
  '{"sub":"10000000-0000-4000-8000-000000000002","role":"authenticated"}',
  true
);

select lives_ok(
  $$ select public.record_document_access(
       '20000000-0000-4000-8000-000000000001', 'preview'
     ) $$,
  'an active view-only recipient can preview a document'
);

reset role;
set local role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', true);
select set_config(
  'request.jwt.claims',
  '{"sub":"10000000-0000-4000-8000-000000000001","role":"authenticated"}',
  true
);

select is(
  (
    select count(*)::integer
    from public.audit_logs
    where document_id = '20000000-0000-4000-8000-000000000001'
      and actor_id = '10000000-0000-4000-8000-000000000002'
      and action = 'preview'
  ),
  1,
  'previewing writes exactly one correctly attributed audit event'
);

reset role;
set local role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000002', true);
select set_config(
  'request.jwt.claims',
  '{"sub":"10000000-0000-4000-8000-000000000002","role":"authenticated"}',
  true
);

select lives_ok(
  $$ select public.record_auth_event('login') $$,
  'an authenticated account can record a login event'
);

select is(
  (
    select count(*)::integer
    from public.audit_logs
    where actor_id = '10000000-0000-4000-8000-000000000002'
      and document_id is null
      and action = 'login'
  ),
  1,
  'an account can read its own authentication audit event'
);

select is(
  (select public.verify_audit_log_chain()),
  true,
  'the audit hash chain verifies after appending events'
);

select ok(
  not has_table_privilege('authenticated', 'public.audit_logs', 'INSERT')
  and not has_table_privilege('authenticated', 'public.audit_logs', 'UPDATE')
  and not has_table_privilege('authenticated', 'public.audit_logs', 'DELETE')
  and not has_table_privilege('authenticated', 'public.audit_logs', 'TRUNCATE'),
  'authenticated users have no direct audit-log mutation privileges'
);

reset role;
update public.document_shares
set permission = 'download'
where id = '30000000-0000-4000-8000-000000000001';
set local role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000002', true);
select set_config(
  'request.jwt.claims',
  '{"sub":"10000000-0000-4000-8000-000000000002","role":"authenticated"}',
  true
);

select is(
  (
    select count(*)::integer
    from storage.objects
    where bucket_id = 'documents'
      and name = '10000000-0000-4000-8000-000000000001/shared-object'
  ),
  1,
  'a recipient with download permission can directly read the stored object'
);

select lives_ok(
  $$ select public.record_document_access(
       '20000000-0000-4000-8000-000000000001', 'download'
     ) $$,
  'a download-granted recipient can record a download'
);

reset role;
set local role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', true);
select set_config(
  'request.jwt.claims',
  '{"sub":"10000000-0000-4000-8000-000000000001","role":"authenticated"}',
  true
);

select is(
  (
    select count(*)::integer
    from public.audit_logs
    where document_id = '20000000-0000-4000-8000-000000000001'
      and actor_id = '10000000-0000-4000-8000-000000000002'
      and action = 'download'
  ),
  1,
  'downloading writes exactly one correctly attributed audit event'
);

reset role;
update public.document_shares
set permission = 'view'
where id = '30000000-0000-4000-8000-000000000001';
set local role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000002', true);
select set_config(
  'request.jwt.claims',
  '{"sub":"10000000-0000-4000-8000-000000000002","role":"authenticated"}',
  true
);

select is(
  (
    select count(*)::integer
    from public.audit_logs
    where document_id = '20000000-0000-4000-8000-000000000001'
  ),
  0,
  'a recipient cannot read the owner-visible document audit history'
);

reset role;
set local role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', true);
select set_config(
  'request.jwt.claims',
  '{"sub":"10000000-0000-4000-8000-000000000001","role":"authenticated"}',
  true
);

select is(
  (
    select count(*)::integer
    from public.audit_logs
    where document_id = '20000000-0000-4000-8000-000000000001'
      and actor_id = '10000000-0000-4000-8000-000000000001'
      and action = 'upload'
  ),
  1,
  'uploading document metadata automatically records an upload event'
);

reset role;
select throws_ok(
  $$ update public.audit_logs set action = 'login'
     where document_id = '20000000-0000-4000-8000-000000000001'
       and action = 'upload' $$,
  '55000',
  'audit logs are append-only',
  'audit log updates are rejected'
);

select throws_ok(
  $$ delete from public.audit_logs
     where document_id = '20000000-0000-4000-8000-000000000001'
       and action = 'upload' $$,
  '55000',
  'audit logs are append-only',
  'audit log deletes are rejected'
);

select throws_ok(
  $$ truncate public.audit_logs $$,
  '55000',
  'audit logs are append-only',
  'audit log truncation is rejected'
);

select is(
  (select public.verify_audit_log_chain()),
  true,
  'the hash chain remains valid after rejected mutations'
);

reset role;
set local role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', true);
select set_config(
  'request.jwt.claims',
  '{"sub":"10000000-0000-4000-8000-000000000001","role":"authenticated"}',
  true
);

select lives_ok(
  $$ select public.revoke_document_share(
       '30000000-0000-4000-8000-000000000001'
     ) $$,
  'the owner can revoke a document share'
);

select is(
  (
    select count(*)::integer
    from public.audit_logs
    where document_id = '20000000-0000-4000-8000-000000000001'
      and actor_id = '10000000-0000-4000-8000-000000000001'
      and target_user_id = '10000000-0000-4000-8000-000000000002'
      and action = 'revoked'
  ),
  1,
  'revoking writes exactly one correctly attributed audit event'
);

set local role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000002', true);
select set_config(
  'request.jwt.claims',
  '{"sub":"10000000-0000-4000-8000-000000000002","role":"authenticated"}',
  true
);

select is(
  (select count(*)::integer from public.documents
   where id = '20000000-0000-4000-8000-000000000001'),
  0,
  'a revoked recipient immediately loses metadata access'
);

select throws_ok(
  $$ select public.record_document_access(
       '20000000-0000-4000-8000-000000000001', 'preview'
     ) $$,
  '42501',
  'not authorized',
  'a revoked recipient immediately loses preview access'
);

reset role;
set local role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000002', true);
select set_config(
  'request.jwt.claims',
  '{"sub":"10000000-0000-4000-8000-000000000002","role":"authenticated"}',
  true
);

select throws_ok(
  $$ select public.delete_document(
       '20000000-0000-4000-8000-000000000001'
     ) $$,
  '42501',
  'not authorized',
  'a non-owner cannot delete a document'
);

reset role;
set local role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', true);
select set_config(
  'request.jwt.claims',
  '{"sub":"10000000-0000-4000-8000-000000000001","role":"authenticated"}',
  true
);

select lives_ok(
  $$ select public.delete_document(
       '20000000-0000-4000-8000-000000000001'
     ) $$,
  'the owner can delete a document'
);

select is(
  (
    select count(*)::integer
    from public.documents
    where id = '20000000-0000-4000-8000-000000000001'
  ),
  0,
  'deleted documents are no longer visible to their former owner'
);

select is(
  (
    select count(*)::integer
    from storage.objects
    where bucket_id = 'documents'
      and name = '10000000-0000-4000-8000-000000000001/shared-object'
  ),
  0,
  'deleted documents are no longer readable from Storage'
);

select lives_ok(
  $$ select public.delete_document(
       '20000000-0000-4000-8000-000000000001'
     ) $$,
  'retrying document deletion is safe'
);

select is(
  (
    select count(*)::integer
    from public.audit_logs
    where document_id = '20000000-0000-4000-8000-000000000001'
      and actor_id = '10000000-0000-4000-8000-000000000001'
      and action = 'delete'
  ),
  1,
  'deletion writes exactly one owner-attributed audit event'
);

reset role;
alter table public.audit_logs disable trigger audit_logs_reject_update_delete;
update public.audit_logs
set entry_hash = repeat('0', 64)
where sequence_id = (select max(sequence_id) from public.audit_logs);
alter table public.audit_logs enable trigger audit_logs_reject_update_delete;

select is(
  (select public.verify_audit_log_chain()),
  false,
  'hash-chain verification detects privileged alteration of an audit entry'
);

select * from finish();
rollback;
