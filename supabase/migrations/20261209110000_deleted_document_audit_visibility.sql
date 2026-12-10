create function public.is_document_owner(p_document_id uuid)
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
      and document.owner_id = auth.uid()
  );
$$;

drop policy "Owners and actors can read relevant audit history"
  on public.audit_logs;

create policy "Owners and actors can read relevant audit history"
  on public.audit_logs for select to authenticated
  using (
    (
      document_id is not null
      and (select public.is_document_owner(document_id))
    )
    or (
      document_id is null
      and actor_id = (select auth.uid())
    )
  );

revoke all on function public.is_document_owner(uuid) from public, anon;
grant execute on function public.is_document_owner(uuid) to authenticated;
