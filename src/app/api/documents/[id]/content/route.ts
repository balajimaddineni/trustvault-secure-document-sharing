import { jsonError } from "@/lib/http";
import { createStorageAdminClient } from "@/lib/supabase/admin";
import { getAuthenticatedSupabase } from "@/lib/supabase/authenticated";

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { configured, supabase, user } = await getAuthenticatedSupabase();
  if (!configured || !supabase) {
    return jsonError("Supabase is not configured for this application.", 503);
  }
  if (!user) {
    return jsonError("Sign in to access this document.", 401);
  }

  const { id } = await params;
  if (!UUID_PATTERN.test(id)) {
    return jsonError("Document not found.", 404);
  }

  const { data: document, error: documentError } = await supabase
    .from("documents")
    .select("id, owner_id, name, storage_path, mime_type")
    .eq("id", id)
    .maybeSingle();

  if (documentError) {
    console.error("Document access lookup failed:", documentError.message);
    return jsonError("Could not verify document access.", 500);
  }
  if (!document) {
    return jsonError("Document not found.", 404);
  }

  const isOwner = document.owner_id === user.id;
  let permission: "owner" | "view" | "download" = isOwner ? "owner" : "view";

  if (!isOwner) {
    const { data: share, error: shareError } = await supabase
      .from("document_shares")
      .select("permission, expires_at, revoked_at")
      .eq("document_id", document.id)
      .eq("recipient_id", user.id)
      .maybeSingle();

    if (shareError) {
      console.error("Share access lookup failed:", shareError.message);
      return jsonError("Could not verify document access.", 500);
    }

    const expired = share?.expires_at
      ? new Date(share.expires_at).getTime() <= Date.now()
      : false;
    if (!share || share.revoked_at || expired) {
      return jsonError("Document not found.", 404);
    }
    permission = share.permission;
  }

  const downloadRequested =
    new URL(request.url).searchParams.get("download") === "1";
  if (downloadRequested && permission === "view") {
    return jsonError("This document is view-only.", 403);
  }

  const admin = createStorageAdminClient();
  const { data: file, error: storageError } = await admin.storage
    .from("documents")
    .download(document.storage_path);

  if (storageError || !file) {
    console.error("Document retrieval failed:", storageError?.message ?? "No file returned.");
    return jsonError("The document could not be retrieved.", 502);
  }

  const action = downloadRequested ? "download" : "preview";
  const { error: auditError } = await supabase.rpc("record_document_access", {
    p_document_id: document.id,
    p_action: action,
  });
  if (auditError?.code === "42501") {
    return jsonError("Document access was revoked or expired.", 404);
  }
  if (auditError) {
    console.error("Document access audit failed:", auditError.message);
    return jsonError("Could not record document access.", 500);
  }

  const encodedName = encodeURIComponent(document.name).replace(
    /['()*]/g,
    (character) => `%${character.charCodeAt(0).toString(16).toUpperCase()}`,
  );
  const fallbackName = document.name
    .replace(/[^\x20-\x7e]/g, "_")
    .replace(/["\\;]/g, "_");
  const contentSecurityPolicy =
    document.mime_type === "application/pdf" && !downloadRequested
      ? "default-src 'none'; frame-ancestors 'self'"
      : "default-src 'none'; sandbox; frame-ancestors 'self'";

  return new Response(file, {
    status: 200,
    headers: {
      "Content-Type": document.mime_type,
      "Content-Disposition": `${downloadRequested ? "attachment" : "inline"}; filename="${fallbackName}"; filename*=UTF-8''${encodedName}`,
      "Cache-Control": "private, no-store, max-age=0",
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "no-referrer",
      "Content-Security-Policy": contentSecurityPolicy,
    },
  });
}
