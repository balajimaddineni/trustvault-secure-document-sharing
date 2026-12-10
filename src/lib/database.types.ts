export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[];

export type DocumentPermission = "view" | "download";

export interface Database {
  public: {
    Tables: {
      documents: {
        Row: {
          id: string;
          owner_id: string;
          name: string;
          storage_path: string;
          mime_type: string;
          size_bytes: number;
          created_at: string;
          deleted_at: string | null;
        };
        Insert: {
          id?: string;
          owner_id: string;
          name: string;
          storage_path: string;
          mime_type: string;
          size_bytes: number;
          created_at?: string;
          deleted_at?: string | null;
        };
        Update: Partial<Database["public"]["Tables"]["documents"]["Insert"]>;
        Relationships: [];
      };
      document_shares: {
        Row: {
          id: string;
          document_id: string;
          recipient_id: string;
          recipient_email: string;
          permission: DocumentPermission;
          expires_at: string | null;
          revoked_at: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          document_id: string;
          recipient_id: string;
          recipient_email: string;
          permission: DocumentPermission;
          expires_at?: string | null;
          revoked_at?: string | null;
          created_at?: string;
        };
        Update: Partial<
          Database["public"]["Tables"]["document_shares"]["Insert"]
        >;
        Relationships: [];
      };
      audit_logs: {
        Row: {
          id: string;
          sequence_id: number;
          document_id: string | null;
          actor_id: string | null;
          action: string;
          target_user_id: string | null;
          created_at: string;
          previous_hash: string;
          entry_hash: string;
        };
        Insert: {
          id?: string;
          sequence_id?: number;
          document_id?: string | null;
          actor_id?: string | null;
          action: string;
          target_user_id?: string | null;
          created_at?: string;
          previous_hash?: string;
          entry_hash?: string;
        };
        Update: Partial<Database["public"]["Tables"]["audit_logs"]["Insert"]>;
        Relationships: [];
      };
    };
    Views: Record<string, never>;
    Functions: {
      share_document_with_email: {
        Args: {
          p_document_id: string;
          p_recipient_email: string;
          p_permission: DocumentPermission;
          p_expires_at: string | null;
        };
        Returns: string;
      };
      revoke_document_share: {
        Args: { p_share_id: string };
        Returns: boolean;
      };
      record_document_access: {
        Args: { p_document_id: string; p_action: "preview" | "download" };
        Returns: undefined;
      };
      record_auth_event: {
        Args: { p_action: "login" | "signup" };
        Returns: undefined;
      };
      verify_audit_log_chain: {
        Args: Record<PropertyKey, never>;
        Returns: boolean;
      };
      delete_document: {
        Args: { p_document_id: string };
        Returns: string;
      };
    };
    Enums: {
      document_permission: DocumentPermission;
    };
    CompositeTypes: Record<string, never>;
  };
}
