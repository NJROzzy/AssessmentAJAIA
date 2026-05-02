export type User = {
  id: string;
  name: string;
  email: string;
};

export type DocumentLayoutMode = "standard" | "two-column";
export type SharePermission = "viewer" | "editor";

export type ShareRecord = {
  id: string;
  userId: string;
  userName: string;
  userEmail: string;
  permission: SharePermission;
  sharedAt: string;
};

export type AttachmentRecord = {
  id: string;
  label: string;
  fileName: string;
  mimeType: string;
  dataUrl: string;
  sizeBytes: number;
  uploadedAt: string;
  uploadedById: string;
  uploadedByName: string;
};

export type DocumentSummary = {
  id: string;
  title: string;
  ownerId: string;
  ownerName: string;
  access: "owned" | "shared";
  createdAt: string;
  updatedAt: string;
  snippet: string;
  sourceFileName?: string;
  attachmentCount: number;
  layoutMode: DocumentLayoutMode;
};

export type DocumentDetail = DocumentSummary & {
  contentHtml: string;
  attachmentSectionTitle: string;
  canEdit: boolean;
  canManageAccess: boolean;
  shares: ShareRecord[];
  attachments: AttachmentRecord[];
  comments: CommentRecord[];
  versions: VersionRecord[];
};

export type DocumentGroups = {
  owned: DocumentSummary[];
  shared: DocumentSummary[];
};

export type CommentRecord = {
  id: string;
  body: string;
  selectedText: string;
  status: "open" | "resolved";
  createdAt: string;
  authorId: string;
  authorName: string;
};

export type VersionRecord = {
  id: string;
  title: string;
  contentHtml: string;
  layoutMode: DocumentLayoutMode;
  attachmentSectionTitle: string;
  createdAt: string;
  createdById: string;
  createdByName: string;
  reason: string;
  summary: string;
};

export type PresenceRecord = {
  userId: string;
  userName: string;
  activity: "viewing" | "editing";
  lastSeen: string;
};
