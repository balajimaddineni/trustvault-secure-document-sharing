"use client";

import {
  ArrowDownToLine,
  Check,
  ChevronDown,
  File,
  FileImage,
  FileText,
  Files,
  LayoutDashboard,
  LoaderCircle,
  LockKeyhole,
  LogOut,
  Mail,
  Plus,
  Search,
  Share2,
  ShieldCheck,
  Trash2,
  Upload,
  Users,
  X,
} from "lucide-react";
import { useRouter } from "next/navigation";
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  useCallback,
  type ChangeEvent,
  type FormEvent,
  type ReactNode,
} from "react";
import type { Database, DocumentPermission } from "@/lib/database.types";
import { createBrowserSupabaseClient } from "@/lib/supabase/browser";
import Link from "next/link";

type DocumentRow = Pick<
  Database["public"]["Tables"]["documents"]["Row"],
  "id" | "owner_id" | "name" | "mime_type" | "size_bytes" | "created_at"
>;
type ShareRow = Pick<
  Database["public"]["Tables"]["document_shares"]["Row"],
  | "id"
  | "document_id"
  | "recipient_id"
  | "recipient_email"
  | "permission"
  | "expires_at"
  | "revoked_at"
>;
type AuditLogRow = Pick<
  Database["public"]["Tables"]["audit_logs"]["Row"],
  | "id"
  | "sequence_id"
  | "document_id"
  | "actor_id"
  | "action"
  | "target_user_id"
  | "created_at"
  | "entry_hash"
>;
type WorkspaceProps = {
  user: { id: string; email: string };
  documents: DocumentRow[];
  shares: ShareRow[];
  auditLogs: AuditLogRow[];
  auditIntegrity: boolean;
};
type Tab = "all" | "shared";

export function Workspace({
  user,
  documents,
  shares,
  auditLogs,
  auditIntegrity,
}: WorkspaceProps) {
  const router = useRouter();
  const fileInput = useRef<HTMLInputElement>(null);
  const profileMenuRef = useRef<HTMLDivElement>(null);
  const [tab, setTab] = useState<Tab>("all");
  const [query, setQuery] = useState("");
  const [uploading, setUploading] = useState(false);
  const [deletingDocumentId, setDeletingDocumentId] = useState<string | null>(null);
  const [message, setMessage] = useState("");
  const [errorMessage, setErrorMessage] = useState("");
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const [shareDocument, setShareDocument] = useState<DocumentRow | null>(null);
  const [previewDocument, setPreviewDocument] = useState<DocumentRow | null>(null);
  const [now, setNow] = useState(0);

  const handlePreviewAccessLost = useCallback((revoked: boolean) => {
    setPreviewDocument(null);
    setErrorMessage(
      revoked
        ? "Access to this document was revoked or expired."
        : "Could not verify access. The preview was closed.",
    );
    if (revoked) router.refresh();
  }, [router]);

  useEffect(() => {
    const refresh = () => setNow(Date.now());
    const initialTimer = window.setTimeout(refresh, 0);
    const interval = window.setInterval(refresh, 30_000);
    return () => {
      window.clearTimeout(initialTimer);
      window.clearInterval(interval);
    };
  }, []);
  useEffect(() => {
    if (!profileMenuOpen) return;

    function handlePointerDown(event: PointerEvent) {
      if (
        event.target instanceof Node &&
        !profileMenuRef.current?.contains(event.target)
      ) {
        setProfileMenuOpen(false);
      }
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") setProfileMenuOpen(false);
    }

    document.addEventListener("pointerdown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [profileMenuOpen]);
  const activeShares = useMemo(
    () =>
      shares.filter(
        (share) =>
          !share.revoked_at &&
          (!share.expires_at || new Date(share.expires_at).getTime() > now),
      ),
    [now, shares],
  );
  const visibleDocuments = documents.filter((document) => {
    const isSharedWithMe =
      document.owner_id !== user.id &&
      activeShares.some(
        (share) => share.document_id === document.id && share.recipient_id === user.id,
      );
    const matchesTab = tab === "all" ? document.owner_id === user.id : isSharedWithMe;
    return matchesTab && document.name.toLowerCase().includes(query.toLowerCase());
  });
  const sharedByMe = activeShares.filter((share) =>
    documents.some(
      (document) => document.id === share.document_id && document.owner_id === user.id,
    ),
  ).length;
  const sharedWithMe = documents.filter(
    (document) => document.owner_id !== user.id,
  ).length;

  async function uploadFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;

    setMessage("");
    setErrorMessage("");
    setUploading(true);
    const formData = new FormData();
    formData.set("file", file);

    try {
      const response = await fetch("/api/documents", {
        method: "POST",
        body: formData,
      });
      const result = (await response.json()) as { error?: string };
      if (!response.ok) {
        throw new Error(result.error ?? "The document could not be uploaded.");
      }
      setMessage(`${file.name} was added to your private files.`);
      router.refresh();
    } catch (error) {
      setErrorMessage(
        error instanceof Error ? error.message : "The document could not be uploaded.",
      );
    } finally {
      setUploading(false);
    }
  }

  async function deleteDocument(document: DocumentRow) {
    if (
      !window.confirm(
        `Delete "${document.name}"? This removes the stored file and immediately revokes all access.`,
      )
    ) {
      return;
    }

    setMessage("");
    setErrorMessage("");
    setDeletingDocumentId(document.id);
    try {
      const response = await fetch(`/api/documents/${document.id}`, {
        method: "DELETE",
      });
      const result = (await response.json()) as { error?: string };
      if (!response.ok) {
        throw new Error(result.error ?? "The document could not be deleted.");
      }

      setMessage(`${document.name} was deleted and its access was revoked.`);
      router.refresh();
    } catch (error) {
      setErrorMessage(
        error instanceof Error ? error.message : "The document could not be deleted.",
      );
    } finally {
      setDeletingDocumentId(null);
    }
  }

  async function signOut() {
    const supabase = createBrowserSupabaseClient();
    const { error } = await supabase.auth.signOut();
    if (error) {
      setErrorMessage(`Could not sign out: ${error.message}`);
      return;
    }
    router.replace("/");
    router.refresh();
  }

  const initials = user.email.slice(0, 1).toUpperCase();

  return (
    <main className="app-shell">
      <aside className="sidebar">
        <Link href="/" className="brand">
          <span className="brand-mark"><LockKeyhole size={19} /></span>
          <span>Vaultline</span>
        </Link>
        <div className="workspace-switcher">
          <span className="workspace-avatar">W</span>
          <span className="workspace-switcher-copy">
            <strong>Personal workspace</strong>
            <small>Secure space</small>
          </span>
          <ChevronDown size={15} />
        </div>
        <p className="nav-label">WORKSPACE</p>
        <nav className="main-nav" aria-label="Workspace navigation">
          <button
            className={`nav-item ${tab === "all" ? "active" : ""}`}
            onClick={() => setTab("all")}
          >
            <LayoutDashboard size={17} /> Overview
          </button>
          <button
            className={`nav-item ${tab === "all" ? "active-sub" : ""}`}
            onClick={() => setTab("all")}
          >
            <Files size={17} /> My documents
            <span className="nav-count">{documents.filter((d) => d.owner_id === user.id).length}</span>
          </button>
          <button
            className={`nav-item ${tab === "shared" ? "active" : ""}`}
            onClick={() => setTab("shared")}
          >
            <Users size={17} /> Shared with me
            <span className="nav-count">{sharedWithMe}</span>
          </button>
        </nav>
        <div className="sidebar-bottom">
          <div className="sidebar-security">
            <span className="security-icon"><ShieldCheck size={17} /></span>
            <strong>Protected workspace</strong>
            <p>Access is checked every time a file is opened.</p>
          </div>
          <div className="sidebar-user">
            <span className="user-avatar">{initials}</span>
            <span className="sidebar-user-copy">
              <strong>{user.email.split("@")[0]}</strong>
              <small>{user.email}</small>
            </span>
            <button className="icon-button" onClick={signOut} aria-label="Sign out" title="Sign out">
              <LogOut size={16} />
            </button>
          </div>
        </div>
      </aside>

      <section className="main-panel">
        <header className="topbar">
          <div className="breadcrumbs">
            <span>Workspace</span><span className="breadcrumb-divider">/</span>
            <strong>{tab === "shared" ? "Shared with me" : "My documents"}</strong>
          </div>
          <div className="topbar-right">
            <span className="protected-indicator"><span /> Permission checks on every request</span>
            <div className="profile-menu-container" ref={profileMenuRef}>
              <button
                className="profile-menu-trigger"
                aria-label="Open account menu"
                aria-haspopup="menu"
                aria-expanded={profileMenuOpen}
                aria-controls="profile-menu"
                onClick={() => setProfileMenuOpen((open) => !open)}
              >
                <span className="user-avatar topbar-avatar">{initials}</span>
                <ChevronDown size={14} aria-hidden="true" />
              </button>
              {profileMenuOpen && (
                <div className="profile-menu" id="profile-menu" role="menu">
                  <div className="profile-menu-account">
                    <span>Signed in as</span>
                    <strong title={user.email}>{user.email}</strong>
                  </div>
                  <button
                    className="profile-menu-signout"
                    role="menuitem"
                    onClick={() => {
                      setProfileMenuOpen(false);
                      void signOut();
                    }}
                  >
                    <LogOut size={15} />
                    Sign out
                  </button>
                </div>
              )}
            </div>
          </div>
        </header>

        <div className="content">
          <div className="page-heading">
            <div>
              <p className="eyebrow">YOUR SECURE SPACE</p>
              <h1>{tab === "shared" ? "Shared with me" : "Your documents"}</h1>
              <p className="page-subtitle">
                {tab === "shared"
                  ? "Files shared with you, with access set by each owner."
                  : "Keep important files protected and share them on your terms."}
              </p>
            </div>
            {tab === "all" && (
              <>
                <input
                  ref={fileInput}
                  className="visually-hidden"
                  type="file"
                  accept=".pdf,.png,.jpg,.jpeg,.txt"
                  onChange={uploadFile}
                />
                <button
                  className="primary-button upload-button"
                  onClick={() => fileInput.current?.click()}
                  disabled={uploading}
                >
                  {uploading ? <LoaderCircle className="spin" size={17} /> : <Plus size={18} />}
                  {uploading ? "Uploading…" : "Upload document"}
                </button>
              </>
            )}
          </div>

          <div className="stats-grid">
            <StatCard label="Documents you own" value={documents.filter((d) => d.owner_id === user.id).length} icon={<Files size={17} />} tone="lavender" />
            <StatCard label="Shared by you" value={sharedByMe} icon={<Share2 size={17} />} tone="mint" />
            <StatCard label="Shared with you" value={sharedWithMe} icon={<Users size={17} />} tone="blue" />
          </div>

          <section className="documents-panel">
            <div className="panel-heading">
              <div>
                <h2>{tab === "shared" ? "Documents shared with you" : "All documents"}</h2>
                <p>{visibleDocuments.length} {visibleDocuments.length === 1 ? "document" : "documents"}</p>
              </div>
              <label className="search-field">
                <Search size={16} />
                <input
                  type="search"
                  placeholder="Search documents"
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  aria-label="Search documents"
                />
              </label>
            </div>

            {message && <div className="inline-notice success-notice"><Check size={16} />{message}</div>}
            {errorMessage && <div className="inline-notice error-notice"><X size={16} />{errorMessage}</div>}

            {visibleDocuments.length ? (
              <div className="table-scroll">
                <table className="document-table">
                  <thead>
                    <tr>
                      <th>NAME</th>
                      <th>ACCESS</th>
                      <th>DATE ADDED</th>
                      <th>SIZE</th>
                      <th><span className="visually-hidden">Actions</span></th>
                    </tr>
                  </thead>
                  <tbody>
                    {visibleDocuments.map((document) => {
                      const owned = document.owner_id === user.id;
                      const myShare = activeShares.find(
                        (share) => share.document_id === document.id && share.recipient_id === user.id,
                      );
                      const ownerShares = owned
                        ? activeShares.filter((share) => share.document_id === document.id)
                        : [];
                      const canDownload = owned || myShare?.permission === "download";
                      return (
                        <tr key={document.id}>
                          <td>
                            <div className="file-name-cell">
                              <span className={`file-icon ${fileTone(document.mime_type)}`}>
                                {fileIcon(document.mime_type)}
                              </span>
                              <span className="file-name-copy">
                                <strong title={document.name}>{document.name}</strong>
                                <small>{document.mime_type.replace("application/", "").replace("image/", "").toUpperCase()}</small>
                              </span>
                            </div>
                          </td>
                          <td>
                            {owned ? (
                              <span className="access-badge private-badge"><LockKeyhole size={13} />{ownerShares.length ? "Shared" : "Private"}</span>
                            ) : (
                              <span className={`access-badge ${myShare?.permission === "download" ? "download-badge" : "view-badge"}`}>
                                {myShare?.permission === "download" ? <ArrowDownToLine size={13} /> : <ShieldCheck size={13} />}
                                {myShare?.permission === "download" ? "Can download" : "View only"}
                              </span>
                            )}
                          </td>
                          <td className="date-cell">{formatDate(document.created_at)}</td>
                          <td className="size-cell">{formatBytes(document.size_bytes)}</td>
                          <td>
                            <div className="row-actions">
                              <button className="row-action" onClick={() => setPreviewDocument(document)}>
                                Preview
                              </button>
                              {canDownload && (
                                <a
                                  className="icon-button"
                                  href={`/api/documents/${document.id}/content?download=1`}
                                  aria-label={`Download ${document.name}`}
                                  title="Download"
                                >
                                  <ArrowDownToLine size={16} />
                                </a>
                              )}
                              {owned && (
                                <>
                                  <button
                                    className="icon-button"
                                    onClick={() => setShareDocument(document)}
                                    aria-label={`Manage sharing for ${document.name}`}
                                    title="Manage sharing"
                                  >
                                    <Share2 size={16} />
                                  </button>
                                  <button
                                    className="icon-button delete-document-action"
                                    onClick={() => void deleteDocument(document)}
                                    disabled={deletingDocumentId === document.id}
                                    aria-label={`Delete ${document.name}`}
                                    title="Delete document"
                                  >
                                    {deletingDocumentId === document.id
                                      ? <LoaderCircle className="spin" size={16} />
                                      : <Trash2 size={16} />}
                                  </button>
                                </>
                              )}
                            </div>
                            {ownerShares.length > 0 && (
                              <span className="sharing-count">
                                <Users size={12} /> Shared with {ownerShares.length}
                              </span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="empty-state">
                <span className="empty-icon">{tab === "shared" ? <Users size={22} /> : <Files size={22} />}</span>
                <h3>{query ? "No matching documents" : tab === "shared" ? "Nothing shared with you yet" : "Your private space is ready"}</h3>
                <p>
                  {query
                    ? "Try a different search term."
                    : tab === "shared"
                      ? "When someone shares a document with your account, it will appear here."
                      : "Upload a file to get started. It stays private until you choose to share it."}
                </p>
                {tab === "all" && !query && (
                  <button className="secondary-button" onClick={() => fileInput.current?.click()}>
                    <Upload size={16} /> Upload your first document
                  </button>
                )}
              </div>
            )}
          </section>

          <section className="documents-panel audit-panel" aria-labelledby="audit-title">
            <div className="panel-heading">
              <div>
                <h2 id="audit-title">Audit history</h2>
                <p>Latest {auditLogs.length} events visible to this account</p>
              </div>
              <span className={`audit-integrity ${auditIntegrity ? "verified" : "failed"}`}>
                {auditIntegrity ? <ShieldCheck size={14} /> : <X size={14} />}
                {auditIntegrity ? "Hash chain verified" : "Integrity check failed"}
              </span>
            </div>
            {auditLogs.length ? (
              <div className="table-scroll">
                <table className="document-table audit-table">
                  <thead>
                    <tr>
                      <th>EVENT</th>
                      <th>DOCUMENT</th>
                      <th>ACTOR</th>
                      <th>TARGET</th>
                      <th>TIME</th>
                      <th>ENTRY HASH</th>
                    </tr>
                  </thead>
                  <tbody>
                    {auditLogs.map((entry) => (
                      <tr key={entry.id}>
                        <td>{auditActionLabel(entry.action)}</td>
                        <td>
                          {documents.find((document) => document.id === entry.document_id)?.name ??
                            (entry.document_id ? "Document" : "Account")}
                        </td>
                        <td>{entry.actor_id === user.id ? "You" : shortId(entry.actor_id)}</td>
                        <td>{shortId(entry.target_user_id)}</td>
                        <td>{formatDateTime(entry.created_at)}</td>
                        <td>
                          <code className="audit-hash" title={entry.entry_hash}>
                            {entry.entry_hash.slice(0, 12)}…
                          </code>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="audit-empty">Document activity will appear here.</div>
            )}
          </section>

          <div className="footer-assurance">
            <ShieldCheck size={16} />
            <span>Access is revalidated for each request. Revoked permissions take effect immediately.</span>
          </div>
        </div>
      </section>

      {shareDocument && (
        <ShareDialog
          document={shareDocument}
          shares={activeShares.filter((share) => share.document_id === shareDocument.id)}
          onClose={() => setShareDocument(null)}
          onChanged={() => router.refresh()}
        />
      )}
      {previewDocument && (
        <PreviewDialog
          document={previewDocument}
          canDownload={
            previewDocument.owner_id === user.id ||
            activeShares.some(
              (share) =>
                share.document_id === previewDocument.id &&
                share.recipient_id === user.id &&
                share.permission === "download",
            )
          }
          onClose={() => setPreviewDocument(null)}
          onAccessLost={handlePreviewAccessLost}
        />
      )}
    </main>
  );
}

function StatCard({
  label,
  value,
  icon,
  tone,
}: {
  label: string;
  value: number;
  icon: ReactNode;
  tone: string;
}) {
  return (
    <div className="stat-card">
      <div className={`stat-icon ${tone}`}>{icon}</div>
      <div><span>{label}</span><strong>{value}</strong></div>
    </div>
  );
}

function ShareDialog({
  document,
  shares,
  onClose,
  onChanged,
}: {
  document: DocumentRow;
  shares: ShareRow[];
  onClose: () => void;
  onChanged: () => void;
}) {
  const [email, setEmail] = useState("");
  const [permission, setPermission] = useState<DocumentPermission>("view");
  const [expiration, setExpiration] = useState("7");
  const [busy, setBusy] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setErrorMessage("");
    try {
      const response = await fetch("/api/shares", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          documentId: document.id,
          recipientEmail: email,
          permission,
          expiresInDays: expiration === "never" ? null : Number(expiration),
        }),
      });
      const result = (await response.json()) as { error?: string };
      if (!response.ok) throw new Error(result.error ?? "Could not share this document.");
      setEmail("");
      onChanged();
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : "Could not share this document.");
    } finally {
      setBusy(false);
    }
  }

  async function revoke(shareId: string) {
    setBusy(true);
    setErrorMessage("");
    try {
      const response = await fetch(`/api/shares/${shareId}`, { method: "DELETE" });
      const result = (await response.json()) as { error?: string };
      if (!response.ok) throw new Error(result.error ?? "Could not revoke access.");
      onChanged();
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : "Could not revoke access.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="modal-backdrop" role="presentation" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <section className="modal-card share-modal" role="dialog" aria-modal="true" aria-labelledby="share-title">
        <div className="modal-heading">
          <div className="modal-icon"><Share2 size={19} /></div>
          <button className="icon-button modal-close" onClick={onClose} aria-label="Close dialog"><X size={18} /></button>
          <p className="eyebrow">DOCUMENT ACCESS</p>
          <h2 id="share-title">Share document</h2>
          <p className="modal-document-name">{document.name}</p>
        </div>
        <form className="share-form" onSubmit={submit}>
          <label htmlFor="recipient-email">Invite a registered user</label>
          <div className="input-with-icon">
            <Mail size={16} />
            <input
              id="recipient-email"
              type="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              placeholder="name@company.com"
              required
            />
          </div>
          <div className="share-options">
            <div>
              <label htmlFor="permission">Permission</label>
              <select id="permission" value={permission} onChange={(event) => setPermission(event.target.value as DocumentPermission)}>
                <option value="view">View only — no download</option>
                <option value="download">View and download</option>
              </select>
            </div>
            <div>
              <label htmlFor="expiration">Access expires</label>
              <select id="expiration" value={expiration} onChange={(event) => setExpiration(event.target.value)}>
                <option value="1">In 1 day</option>
                <option value="7">In 7 days</option>
                <option value="30">In 30 days</option>
                <option value="never">Never</option>
              </select>
            </div>
          </div>
          <p className="permission-note"><LockKeyhole size={14} /> Access is checked on every request. You can revoke it at any time.</p>
          {errorMessage && <p className="form-message error-message">{errorMessage}</p>}
          <button className="primary-button modal-submit" disabled={busy}>
            {busy ? <LoaderCircle className="spin" size={16} /> : <Plus size={16} />}
            {busy ? "Saving…" : "Grant access"}
          </button>
        </form>
        {shares.length > 0 && (
          <div className="current-access">
            <div className="current-access-heading"><h3>People with access</h3><span>{shares.length}</span></div>
            {shares.map((share) => (
              <div className="share-person" key={share.id}>
                <span className="share-person-avatar">{share.recipient_email.slice(0, 1).toUpperCase()}</span>
                <span className="share-person-copy">
                  <strong>{share.recipient_email}</strong>
                  <small>{share.permission === "view" ? "View only" : "Can download"}{share.expires_at ? ` · Expires ${formatDate(share.expires_at)}` : " · No expiry"}</small>
                </span>
                <button className="revoke-button" onClick={() => revoke(share.id)} disabled={busy}>
                  <Trash2 size={14} /> Revoke
                </button>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

function PreviewDialog({
  document,
  canDownload,
  onClose,
  onAccessLost,
}: {
  document: DocumentRow;
  canDownload: boolean;
  onClose: () => void;
  onAccessLost: (revoked: boolean) => void;
}) {
  useEffect(() => {
    let active = true;
    let timer: number;

    async function verifyAccess() {
      try {
        const response = await fetch(`/api/documents/${document.id}/access`, {
          cache: "no-store",
        });
        if (!active) return;
        if (!response.ok) {
          onAccessLost(response.status === 404);
          return;
        }
      } catch {
        if (active) onAccessLost(false);
        return;
      }

      if (active) timer = window.setTimeout(verifyAccess, 5_000);
    }

    timer = window.setTimeout(verifyAccess, 5_000);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [document.id, onAccessLost]);

  return (
    <div className="modal-backdrop preview-backdrop" role="presentation" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <section className="preview-modal" role="dialog" aria-modal="true" aria-labelledby="preview-title">
        <header className="preview-header">
          <div className="preview-file-icon">{fileIcon(document.mime_type)}</div>
          <div><h2 id="preview-title">{document.name}</h2><p>Private document preview</p></div>
          <div className="preview-actions">
            {canDownload && (
              <a className="secondary-button compact-button" href={`/api/documents/${document.id}/content?download=1`}>
                <ArrowDownToLine size={15} /> Download
              </a>
            )}
            <button className="icon-button" onClick={onClose} aria-label="Close preview"><X size={18} /></button>
          </div>
        </header>
        <iframe
          className="document-preview-frame"
          src={`/api/documents/${document.id}/content`}
          title={`Preview of ${document.name}`}
          sandbox={document.mime_type === "application/pdf" ? undefined : ""}
        />
        {!canDownload && (
          <div className="view-only-banner"><ShieldCheck size={15} /> View-only access — downloading is not permitted.</div>
        )}
      </section>
    </div>
  );
}

function fileIcon(mimeType: string) {
  if (mimeType.startsWith("image/")) return <FileImage size={19} />;
  if (mimeType === "application/pdf" || mimeType === "text/plain") return <FileText size={19} />;
  return <File size={19} />;
}

function fileTone(mimeType: string) {
  if (mimeType.startsWith("image/")) return "image-file";
  if (mimeType === "application/pdf") return "pdf-file";
  return "text-file";
}

function formatBytes(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function formatDate(value: string) {
  return new Intl.DateTimeFormat("en", { month: "short", day: "numeric", year: "numeric" }).format(new Date(value));
}

function formatDateTime(value: string) {
  return new Intl.DateTimeFormat("en", {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(new Date(value));
}

function auditActionLabel(action: string) {
  const labels: Record<string, string> = {
    shared: "Access granted",
    revoked: "Access revoked",
    preview: "Document previewed",
    download: "Document downloaded",
    upload: "Document uploaded",
    delete: "Document deleted",
    login: "Signed in",
    signup: "Account created",
  };
  return labels[action] ?? action;
}

function shortId(id: string | null) {
  return id ? id.slice(0, 8) : "—";
}
