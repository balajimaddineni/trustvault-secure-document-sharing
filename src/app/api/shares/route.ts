import { NextResponse } from "next/server";
import { hasSameOrigin, jsonError } from "@/lib/http";
import { getAuthenticatedSupabase } from "@/lib/supabase/authenticated";

type ShareRequest = {
  documentId?: unknown;
  recipientEmail?: unknown;
  permission?: unknown;
  expiresInDays?: unknown;
};

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const EXPIRATION_DAYS = new Set([1, 7, 30]);

export async function POST(request: Request) {
  if (!hasSameOrigin(request)) {
    return jsonError("Request origin could not be verified.", 403);
  }

  const { configured, supabase, user } = await getAuthenticatedSupabase();
  if (!configured || !supabase) {
    return jsonError("Supabase is not configured for this application.", 503);
  }
  if (!user) {
    return jsonError("Sign in to share documents.", 401);
  }

  let body: ShareRequest;
  try {
    body = (await request.json()) as ShareRequest;
  } catch {
    return jsonError("Invalid request body.", 400);
  }

  const documentId = typeof body.documentId === "string" ? body.documentId : "";
  const recipientEmail =
    typeof body.recipientEmail === "string" ? body.recipientEmail.trim() : "";
  const permission =
    body.permission === "view" || body.permission === "download"
      ? body.permission
      : null;
  const expiresInDays =
    body.expiresInDays === null ? null : Number(body.expiresInDays);

  if (!UUID_PATTERN.test(documentId)) {
    return jsonError("Choose a valid document.", 400);
  }
  if (recipientEmail.length > 254 || !EMAIL_PATTERN.test(recipientEmail)) {
    return jsonError("Enter a valid recipient email address.", 400);
  }
  if (!permission) {
    return jsonError("Choose a valid permission level.", 400);
  }
  if (expiresInDays !== null && !EXPIRATION_DAYS.has(expiresInDays)) {
    return jsonError("Choose a supported access expiration.", 400);
  }

  const expiresAt =
    expiresInDays === null
      ? null
      : new Date(Date.now() + expiresInDays * 24 * 60 * 60 * 1000).toISOString();
  const { data: shareId, error } = await supabase.rpc(
    "share_document_with_email",
    {
      p_document_id: documentId,
      p_recipient_email: recipientEmail,
      p_permission: permission,
      p_expires_at: expiresAt,
    },
  );

  if (error) {
    if (error.code === "42501") {
      return jsonError("Only the document owner can grant access.", 403);
    }
    if (error.code === "22023") {
      return jsonError("The recipient must have an active Vaultline account.", 404);
    }
    console.error("Document share failed:", error.message);
    return jsonError("Could not grant document access.", 500);
  }

  return NextResponse.json({ shareId }, { status: 201 });
}
