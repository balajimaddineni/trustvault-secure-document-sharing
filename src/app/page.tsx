import { isAuthSessionMissingError } from "@supabase/supabase-js";
import { AuthPanel } from "@/components/auth-panel";
import { Workspace } from "@/components/workspace";
import { isSupabaseServerConfigured } from "@/lib/supabase/server-config";
import { createServerSupabaseClient } from "@/lib/supabase/server";

export default async function Home() {
  if (!isSupabaseServerConfigured()) {
    return <SetupRequired />;
  }

  const supabase = await createServerSupabaseClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError && !isAuthSessionMissingError(authError)) {
    throw new Error(`Could not verify the current session: ${authError.message}`);
  }

  if (!user) {
    return <AuthPanel />;
  }

  const { data: documents, error: documentError } = await supabase
    .from("documents")
    .select("id, owner_id, name, mime_type, size_bytes, created_at")
    .order("created_at", { ascending: false });

  if (documentError) {
    throw new Error(`Could not load documents: ${documentError.message}`);
  }

  const documentIds = (documents ?? []).map((document) => document.id);
  const { data: shares, error: shareError } = documentIds.length
    ? await supabase
        .from("document_shares")
        .select(
          "id, document_id, recipient_id, recipient_email, permission, expires_at, revoked_at",
        )
        .in("document_id", documentIds)
    : { data: [], error: null };

  if (shareError) {
    throw new Error(`Could not load document access: ${shareError.message}`);
  }

  const [{ data: auditLogs, error: auditError }, { data: auditIntegrity, error: integrityError }] =
    await Promise.all([
      supabase
        .from("audit_logs")
        .select("id, sequence_id, document_id, actor_id, action, target_user_id, created_at, previous_hash, entry_hash")
        .order("sequence_id", { ascending: false })
        .limit(50),
      supabase.rpc("verify_audit_log_chain"),
    ]);

  if (auditError) {
    throw new Error(`Could not load audit history: ${auditError.message}`);
  }
  if (integrityError) {
    throw new Error(`Could not verify audit history: ${integrityError.message}`);
  }

  return (
    <Workspace
      user={{ id: user.id, email: user.email ?? "Account" }}
      documents={documents ?? []}
      shares={shares ?? []}
      auditLogs={auditLogs ?? []}
      auditIntegrity={auditIntegrity}
    />
  );
}

function SetupRequired() {
  return (
    <main className="setup-shell">
      <section className="setup-card">
        <div className="brand-mark" aria-hidden="true">
          <span className="brand-lock">V</span>
        </div>
        <p className="eyebrow">PRIVATE BY DESIGN</p>
        <h1>Connect your secure workspace</h1>
        <p className="setup-copy">
          Add your Supabase project settings to enable authentication, private
          storage, and database-enforced document permissions. Demo sign-in is
          intentionally disabled.
        </p>
        <div className="setup-steps">
          <span>1</span>
          <code>cp .env.example .env.local</code>
          <span>2</span>
          <code>Fill in the Supabase keys</code>
          <span>3</span>
          <code>npx supabase start</code>
        </div>
        <p className="setup-note">
          See <strong>README.md</strong> for local setup and deployment steps.
        </p>
      </section>
    </main>
  );
}
