export type User = {
  id: string;
  name: string;
  email: string;
};

export type DocumentLayoutMode = "standard" | "two-column";

export type ShareRecord = {
  id: string;
  userId: string;
  userName: string;
  userEmail: string;
  permission: string;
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
  shares: ShareRecord[];
  attachments: AttachmentRecord[];
};

export type DocumentGroups = {
  owned: DocumentSummary[];
  shared: DocumentSummary[];
};
