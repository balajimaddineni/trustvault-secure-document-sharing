# Security test guide

## Automated local database checks

Start the local Supabase stack and apply migrations before running the pgTAP
suite:

```sh
npx supabase start
npx supabase db reset
npx supabase test db
```

The suite in `supabase/tests/security.test.sql` exercises database-level
authorization and audit behavior. It does not invoke Next.js HTTP routes, a
browser, or the hosted production project.

## Production smoke test

Use test accounts and non-sensitive documents only. Have three accounts
available:

- **Owner** — uploads a test document and shares it.
- **Recipient** — receives a view-only share.
- **Unrelated user** — has no share to the document.

Run these checks against the deployed URL after confirming the deployed
application and Supabase database both have the latest changes:

1. Sign in as Owner, upload a harmless PDF, and confirm an upload event appears
   in Audit history.
2. Share it with Recipient using **View only**. Confirm the share event is
   shown to Owner.
3. Sign in as Recipient. Open **Shared with me** and preview the document.
   Confirm it renders, and that no Download action is offered.
4. As Recipient, try the document's download endpoint with `?download=1`.
   Expect an authorization denial (HTTP 403). Confirm the Storage object is
   not directly readable through the authenticated Supabase Storage API.
5. As Unrelated user, try the same document content URL and document ID.
   Expect the app to return not found (HTTP 404), with no document bytes.
   Confirm the unrelated account cannot see the document in the workspace.
6. As Recipient, try to share the document. As a non-owner, try to revoke the
   share. Both operations must be denied (HTTP 403); confirm the grant remains
   unchanged.
7. Leave the preview open as Recipient. As Owner, revoke the share. Confirm
   the preview closes without a manual refresh (within the permission polling
   interval), and that the old preview and download URLs return not found.
8. Share a separate test document with download permission. Confirm the
   recipient can download it before revocation. Revoke the grant and confirm
   subsequent requests are denied. A file already downloaded cannot be
   recalled.
9. Confirm the Audit history lists preview, download, revoke, and sign-in
   events as applicable, and displays **Hash chain verified**.

Use the browser Network panel or an authorized API client to inspect HTTP
status codes. Do not copy real user documents into test runs or publish
session cookies, access tokens, or service keys.

## Recording results

Record the deployment URL, deployed commit, test date, account roles (not
their passwords or tokens), expected result, and observed result for each
step. Do not mark the production checks complete based solely on the local
pgTAP suite.
