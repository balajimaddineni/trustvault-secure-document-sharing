import { NextResponse } from "next/server";
import { hasSameOrigin, jsonError } from "@/lib/http";
import { createStorageAdminClient } from "@/lib/supabase/admin";
import { getAuthenticatedSupabase } from "@/lib/supabase/authenticated";

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  if (!hasSameOrigin(request)) {
    return jsonError("Request origin could not be verified.", 403);
  }

  const { configured, supabase, user } = await getAuthenticatedSupabase();
  if (!configured || !supabase) {
    return jsonError("Supabase is not configured for this application.", 503);
  }
  if (!user) {
    return jsonError("Sign in to delete documents.", 401);
  }

  const { id } = await params;
  if (!UUID_PATTERN.test(id)) {
    return jsonError("Document not found.", 404);
  }

  const { data: storagePath, error: deleteError } = await supabase.rpc(
    "delete_document",
    { p_document_id: id },
  );
  if (deleteError) {
    if (deleteError.code === "42501") {
      return jsonError("Only the document owner can delete it.", 403);
    }
    console.error("Document deletion failed:", deleteError.message);
    return jsonError("Could not delete the document.", 500);
  }
  if (!storagePath) {
    console.error("Document deletion returned no storage path.");
    return jsonError("The document was deleted, but its stored file could not be located.", 500);
  }

  const admin = createStorageAdminClient();
  const { error: storageError } = await admin.storage
    .from("documents")
    .remove([storagePath]);
  if (storageError) {
    console.error("Deleted document storage cleanup failed:", storageError.message);
    return jsonError(
      "Access was revoked, but the stored file could not be removed. Retry deletion or contact support.",
      502,
    );
  }

  return NextResponse.json({ deleted: true });
}
