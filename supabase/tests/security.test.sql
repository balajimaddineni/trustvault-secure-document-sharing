begin;

create extension if not exists pgtap with schema extensions;
select plan(7);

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
update public.document_shares
set revoked_at = now()
where id = '30000000-0000-4000-8000-000000000001';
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

select * from finish();
rollback;
