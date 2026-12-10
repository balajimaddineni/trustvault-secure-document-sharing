# Vaultline threat analysis

## Purpose and scope

This document records the current security boundaries, assets, threats, and
mitigations for Vaultline, a Next.js document-sharing application using
Supabase Auth, PostgreSQL, and Supabase Storage. It is an engineering threat
model, not a penetration-test report or a claim that the system is risk-free.

The analysis covers the application code and Supabase schema in this
repository. It assumes the Vercel and Supabase accounts, production secrets,
deployment pipeline, and users' devices are managed by their respective
owners. A compromise of a Vercel or Supabase administrator account or of the
production service secret is outside the protections offered by application
RLS.

## Assets and security goals

| Asset | Security goal |
|---|---|
| Uploaded document bytes | Confidentiality; only owners and authorized recipients can retrieve them |
| Document metadata | Confidentiality and integrity; visible only to an owner or active recipient |
| Share grants | Integrity; only the owner can grant or revoke access |
| Authentication session | Protect against impersonation and unauthorized requests |
| Audit records | Preserve an attributable history of sensitive actions |
| Supabase secret/service-role key | Keep server-only; prevent unauthorized project-wide access |

## Trust boundaries and data flow

1. A user's browser communicates with the Next.js application and Supabase
   Auth. Browser-visible configuration includes the project URL and
   publishable key; it must not include the secret/service-role key.
2. Next.js server routes validate the Supabase session. Document and share
   metadata queries use the authenticated user's Supabase session and RLS.
3. Uploads are written to the private `documents` bucket under a path whose
   first segment is the authenticated user's ID. Database and Storage
   policies constrain access to that owner.
4. Preview and download requests go through the Next.js content route. It
   validates the current grant and requested permission before the server-only
   Storage client retrieves the object. No reusable signed URL is issued.
5. Supabase PostgreSQL RLS and database functions are the authorization
   boundary for row access, sharing, revocation, and access audit entries.

## Threats and mitigations

| Threat | Potential impact | Existing mitigations | Residual risk / follow-up |
|---|---|---|---|
| A user guesses or changes a document ID to read another user's private file | Unauthorized document or metadata disclosure | RLS limits metadata to the owner or an active recipient; the content route requires an authenticated user and checks access; IDs are not treated as capabilities | Keep RLS and route-level checks in place for every new endpoint. Security tests cover private-row isolation. |
| A recipient uses a view-only grant to download a file | Unauthorized persistent copy | The content route rejects `download=1` for view-only grants; Storage's direct-read RLS policy allows recipients only when permission is `download` | Content shown in a browser can still be screenshotted, photographed, or copied. View-only cannot prevent capture of rendered content. |
| An owner revokes a share while a content request is in flight | A request authorized before revocation could otherwise complete afterward | The content route checks the share before Storage retrieval and now revalidates it through `record_document_access` after retrieval and before returning file bytes. This second check also records successful preview/download attempts. | A very small race remains between the final database check and the HTTP response. Revocation prevents subsequent requests; it cannot retract bytes already delivered. |
| A non-owner grants, revokes, or deletes a document | Unauthorized sharing, denial of service, or data loss | `share_document_with_email`, `revoke_document_share`, and `delete_document` verify `auth.uid()` is the document owner; direct table writes are not granted to authenticated users. Deletion disables access in the database before server-side Storage cleanup and records one delete event. | Keep these operations inside owner-checking database functions; test the API and Storage cleanup against the deployed environment. A Storage cleanup failure leaves the document inaccessible and reports an error for retry. |
| A malicious or oversized upload consumes resources or stores an unexpected type | Resource exhaustion or unsafe content handling | The upload route requires authentication, caps the file at 25 MB, allows only PDF, JPEG, PNG, and text/plain, and uses a private bucket with matching restrictions | Browser-provided MIME types can be spoofed. Add content/signature validation and malware scanning if uploads are exposed to untrusted or high-risk users. Vercel request-body limits may also be lower than the app's 25 MB limit. |
| A public or reusable file URL bypasses authorization | Persistent unauthorized access after share revocation | The bucket is private; the application streams through an authenticated route and does not issue signed URLs | Preserve private bucket configuration. Review any future URL-generation or CDN feature for expiry, revocation, and cache behavior. |
| An attacker obtains the service-role/secret key | Project-wide database and Storage access, bypassing RLS | The key is read only in a server-only module and must be configured as a non-public Vercel secret; it is not part of browser configuration | Rotate the key immediately if exposed. Restrict Vercel project access and environment-variable visibility; never log or commit it. |
| Cross-site requests trigger upload/share/revoke actions | Unauthorized state changes using a victim's session | Mutating routes require a matching `Origin` and authenticated session; sharing/revocation also enforce owner checks in the database | Keep same-origin enforcement for new state-changing routes and test missing or mismatched Origin headers. |
| Database permission changes or schema drift break access checks | Availability loss or accidentally permissive behavior | Explicit RLS policies and grants are included in versioned migrations; database security tests exercise isolation, view-only restrictions, owner-only share/revoke, and revocation | Run migrations and tests against the hosted project before release. Local tests do not alone prove production configuration matches. |
| Audit records are altered or important events are omitted | Reduced accountability or incident-response evidence | Upload, share, revoke, preview, download, and authenticated login/signup events are logged; owners can inspect document history in the workspace; update/delete/truncate triggers and grants enforce append-only behavior for application roles; a SHA-256 hash chain is verified when the workspace loads | Failed sign-in attempts and sign-ups requiring email confirmation are not recorded. A database owner/superuser can alter the schema or rebuild the chain; the chain is not anchored outside the database. Add independent export/anchoring and retention controls for stronger tamper evidence. |
| Long-lived authenticated session is left on a shared or compromised device | Another person may act as the signed-in user | Supabase Auth manages sessions; server requests verify the current user, and the UI has sign-out | Configure an appropriate session lifetime, inactivity policy, and MFA requirements in Supabase for the deployment's risk profile. A valid session remains usable until revoked or expired. |
| Malicious content is rendered inline | Browser-side script or parser abuse, phishing, or user deception | Supported content types are restricted; responses use `nosniff` and a restrictive Content Security Policy; the preview iframe is sandboxed | Keep preview formats narrow and headers restrictive. Consider forcing download for formats not needed for inline preview and use malware scanning for production. |

## Security checks in the repository

The Supabase pgTAP suite in `supabase/tests/security.test.sql` currently
checks:

- A different user's private document is not visible by changing the ID.
- A recipient with an active grant can read shared metadata.
- View-only access cannot record a download.
- A recipient cannot share or revoke another owner's document.
- A non-owner cannot delete a document; an owner can, and repeated deletion
  creates exactly one delete audit event while removing document and Storage
  access.
- A revoked recipient loses metadata and preview access.
- Upload, share, revoke, preview, download, login, and delete each generate
  exactly one correctly attributed audit record.
- Application users cannot mutate audit history; update, delete, and truncate
  attempts are rejected, and the hash chain remains valid.

Run locally after starting Supabase and applying migrations:

```sh
npx supabase db reset
npx supabase test db
```

These are focused authorization checks, not a complete security assessment.
The application has also been linted, type-checked, and production-built.

## Prioritized follow-up

1. Apply the latest migration and verify the audit UI and hash check against
   the production Supabase project.
2. Define audit retention and independently export or anchor chain checkpoints
   if evidence must remain verifiable against database-owner changes.
3. Add server-side file-content validation and malware scanning based on the
   expected users and data classification.
4. Define production session expiration, MFA, email confirmation, backups,
   incident response, and secret-rotation procedures.
