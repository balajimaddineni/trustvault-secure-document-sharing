# Vaultline — Secure document sharing

Vaultline is a Next.js app backed by Supabase Auth, PostgreSQL Row Level
Security (RLS), and a private Supabase Storage bucket. It uses real
authentication; there is no mock sign-in or demo-data fallback.

## Local setup

Requirements: Node.js 20.19 or later, Docker, and Docker Compose.

1. Install the project dependencies:

   ```sh
   npm install
   ```

2. Start the local Supabase services (Auth, PostgreSQL, Storage, and Studio):

   ```sh
   npx supabase start
   ```

3. Copy the local API URL and keys printed by Supabase into `.env.local`.
   You can print them again with `npx supabase status -o env`:

   ```sh
   cp .env.example .env.local
   ```

   Set `NEXT_PUBLIC_SUPABASE_URL` and `SUPABASE_URL` to the local API URL,
   `NEXT_PUBLIC_SUPABASE_ANON_KEY` to the anon key, and
   `SUPABASE_SERVICE_ROLE_KEY` to the service-role key. The service-role key
   must remain server-only and must never be committed.

4. Apply the migration and run the database authorization tests:

   ```sh
   npx supabase db reset
   npx supabase test db
   ```

5. Start the app directly:

   ```sh
   npm run dev
   ```

   Or use Docker Compose for the app container while Supabase runs locally:

   ```sh
   docker compose --env-file .env.local up --build
   ```

   Open [http://localhost:3000](http://localhost:3000). Supabase Studio is
   available at [http://localhost:54323](http://localhost:54323).

The local Supabase stack uses Docker. With Compose, the browser-facing URL is
`http://localhost:54321`, while the app container uses
`http://host.docker.internal:54321` for server-side requests.

## Security model

- Document rows, shares, and audit records have RLS enabled. A document ID is
  not an authorization credential.
- Uploads go to a private bucket under a per-user storage path. Direct Storage
  reads are restricted to owners and recipients with download permission.
- Sharing and revocation use database functions that verify the current
  authenticated owner. Document deletion is also owner-checked in the database;
  it immediately disables access, removes the stored file, and retains the
  document metadata needed to preserve its audit history. Recipients must have
  a registered Supabase Auth account.
- The content route re-checks the current database permission for every
  request. It does not issue reusable signed URLs, so revoked and expired
  grants stop working immediately.
- View-only grants are denied the download endpoint and direct Storage reads.
  The inline preview is still content delivered to the viewer's browser; no
  web application can prevent screenshots or copying content that it displays.
  Use a managed DRM viewer if that stronger guarantee is required.
- Upload, share, revoke, preview, download, delete, and authenticated sign-in events
  are written to the audit log. Owners can review document activity in the
  workspace; users can see their own account authentication events. Database
  triggers reject audit-row updates, deletes, and truncation, and a SHA-256
  hash chain is checked when the workspace loads.
- The hash chain detects changes within the application database-role
  boundary; a database owner or superuser who can alter the schema can bypass
  these controls or rebuild the chain. This is not an independently anchored
  or externally retained audit archive. Failed sign-in attempts and sign-ups
  that require email confirmation are not recorded by the authenticated
  application flow.
- Uploads are limited to PDF, PNG, JPEG, or plain-text files up to 25 MB.

## Deploy to Vercel

1. Create a Supabase project and apply the checked-in migration:

   ```sh
   npx supabase link --project-ref YOUR_PROJECT_REF
   npx supabase db push
   ```

2. Add these Vercel environment variables for the appropriate deployment
   environments:

   - `NEXT_PUBLIC_SUPABASE_URL` — Supabase project URL.
   - `NEXT_PUBLIC_SUPABASE_ANON_KEY` — Supabase publishable/anon key.
   - `SUPABASE_URL` — Supabase project URL for server-side access.
   - `SUPABASE_SERVICE_ROLE_KEY` — service-role secret, server-side only.

3. In Supabase Auth settings, set the production site URL and redirect allow
   list to the deployed Vercel domain. Enable email confirmation and any
   organization-required MFA/authentication policies.

The service-role key is used only by the server-side content route after a
user-scoped session and permission check. Never expose it to browser code.

## Validation

```sh
npm run lint
npm run build
npx supabase test db
```

The pgTAP suite covers database authorization and audit integrity, but not
deployed HTTP behavior. Follow [SECURITY-TESTING.md](./SECURITY-TESTING.md)
to run the production smoke checks with test accounts. AI assistance and its
verification limits are documented in [PROMPTS.md](./PROMPTS.md).
