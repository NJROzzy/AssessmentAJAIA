import type {
  DocumentDetail,
  DocumentGroups,
  PresenceRecord,
  SharePermission,
  User,
} from "./types";

let demoUserId = "";
const rawApiBaseUrl = import.meta.env.VITE_API_BASE_URL?.trim() ?? "";
const apiBaseUrl = rawApiBaseUrl.replace(/\/+$/, "");

export class ApiError extends Error {
  status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

type JsonValue = Record<string, unknown> | Array<unknown> | null;

export function setDemoUserId(userId: string) {
  demoUserId = userId;
}

async function request<T>(path: string, init?: RequestInit) {
  const headers = new Headers(init?.headers);

  if (demoUserId) {
    headers.set("X-Demo-User-Id", demoUserId);
  }

  if (init?.body && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }

  const response = await fetch(`${apiBaseUrl}${path}`, {
    ...init,
    headers,
  });

  const raw = await response.text();
  const data = raw ? (JSON.parse(raw) as JsonValue) : null;

  if (!response.ok) {
    const message =
      data && !Array.isArray(data) && typeof data.error === "string"
        ? data.error
        : "Request failed";

    throw new ApiError(message, response.status);
  }

  return data as T;
}

export const api = {
  listUsers() {
    return request<{ users: User[] }>("/api/users");
  },
  listDocuments() {
    return request<DocumentGroups>("/api/documents");
  },
  getDocument(documentId: string) {
    return request<DocumentDetail>(`/api/documents/${documentId}`);
  },
  createDocument(payload: {
    title: string;
    contentHtml: string;
    layoutMode: "standard" | "two-column";
    attachmentSectionTitle: string;
    sourceFileName?: string;
  }) {
    return request<DocumentDetail>("/api/documents", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },
  updateDocument(
    documentId: string,
    payload: {
      title: string;
      contentHtml: string;
      layoutMode: "standard" | "two-column";
      attachmentSectionTitle: string;
    },
  ) {
    return request<DocumentDetail>(`/api/documents/${documentId}`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    });
  },
  updateSharePermission(
    documentId: string,
    shareId: string,
    payload: { permission: SharePermission },
  ) {
    return request<DocumentDetail>(`/api/documents/${documentId}/shares/${shareId}`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    });
  },
  shareDocument(documentId: string, payload: { email: string; permission: SharePermission }) {
    return request<DocumentDetail>(`/api/documents/${documentId}/share`, {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },
  addAttachment(
    documentId: string,
    payload: {
      fileName: string;
      mimeType: string;
      dataUrl: string;
      sizeBytes: number;
    },
  ) {
    return request<DocumentDetail>(`/api/documents/${documentId}/attachments`, {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },
  renameAttachment(
    documentId: string,
    attachmentId: string,
    payload: { label: string },
  ) {
    return request<DocumentDetail>(
      `/api/documents/${documentId}/attachments/${attachmentId}`,
      {
        method: "PATCH",
        body: JSON.stringify(payload),
      },
    );
  },
  deleteAttachment(documentId: string, attachmentId: string) {
    return request<DocumentDetail>(
      `/api/documents/${documentId}/attachments/${attachmentId}`,
      {
        method: "DELETE",
      },
    );
  },
  addComment(
    documentId: string,
    payload: { body: string; selectedText: string },
  ) {
    return request<DocumentDetail>(`/api/documents/${documentId}/comments`, {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },
  updateCommentStatus(
    documentId: string,
    commentId: string,
    payload: { status: "open" | "resolved" },
  ) {
    return request<DocumentDetail>(`/api/documents/${documentId}/comments/${commentId}`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    });
  },
  restoreVersion(documentId: string, versionId: string) {
    return request<DocumentDetail>(`/api/documents/${documentId}/versions/${versionId}/restore`, {
      method: "POST",
    });
  },
  heartbeatPresence(
    documentId: string,
    payload: { activity: "viewing" | "editing" },
  ) {
    return request<{ activeUsers: PresenceRecord[] }>(`/api/documents/${documentId}/presence`, {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },
};
