import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import crypto from "node:crypto";
import { sanitizeHtml } from "./sanitize.mjs";

const SEED_USERS = [
  {
    id: "user-alice",
    name: "Alice Kim",
    email: "alice@ajaia.local",
  },
  {
    id: "user-bob",
    name: "Bob Singh",
    email: "bob@ajaia.local",
  },
  {
    id: "user-casey",
    name: "Casey Rivera",
    email: "casey@ajaia.local",
  },
];

const SEED_DOCS = [
  {
    id: "doc-ajaia-demo",
    ownerId: "user-alice",
    title: "Ajaia collaboration demo",
    contentHtml:
      "<h1>Ajaia collaboration demo</h1><p>This starter document shows the full workflow: rich-text editing, persistence, imports, and sharing between seeded users.</p><ul><li>Switch to Bob to see a shared document.</li><li>Create a fresh draft or import a .txt or .md file.</li><li>Share your own work back to Alice or Casey.</li></ul>",
    sourceFileName: null,
    createdAt: "2026-05-02T15:00:00.000Z",
    updatedAt: "2026-05-02T15:00:00.000Z",
    lastEditedById: "user-alice",
  },
  {
    id: "doc-bob-brief",
    ownerId: "user-bob",
    title: "Import ideas",
    contentHtml:
      "<h2>Import ideas</h2><p>Plain text and markdown uploads become editable documents so teams can pull outside notes into a shared draft quickly.</p><ol><li>Drag in a markdown brief.</li><li>Refine it with headings and lists.</li><li>Share the result with a teammate.</li></ol>",
    sourceFileName: null,
    createdAt: "2026-05-02T15:20:00.000Z",
    updatedAt: "2026-05-02T15:20:00.000Z",
    lastEditedById: "user-bob",
  },
];

const SEED_SHARES = [
  {
    id: "share-alice-to-bob",
    documentId: "doc-ajaia-demo",
    userId: "user-bob",
    permission: "editor",
    sharedById: "user-alice",
    createdAt: "2026-05-02T15:30:00.000Z",
  },
];

const ALLOWED_ATTACHMENT_TYPES = new Set([
  "image/gif",
  "image/jpeg",
  "image/png",
  "image/webp",
]);
const MAX_ATTACHMENT_BYTES = 1_500_000;
const ALLOWED_LAYOUT_MODES = new Set(["standard", "two-column"]);
const DEFAULT_ATTACHMENT_SECTION_TITLE = "Photos and supporting visuals";

export class StoreError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.name = "StoreError";
    this.status = status;
  }
}

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function stripHtml(html) {
  return html
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function escapeHtmlText(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function replaceTokenVariants(source, fromToken, toToken) {
  let next = source.split(fromToken).join(toToken);
  const escapedFrom = escapeHtmlText(fromToken);
  const escapedTo = escapeHtmlText(toToken);

  if (escapedFrom !== fromToken || escapedTo !== toToken) {
    next = next.split(escapedFrom).join(escapedTo);
  }

  return next;
}

function replaceAttachmentCitationsInHtml(html, previousNames, nextName) {
  const targetName = typeof nextName === "string" ? nextName.trim() : "";

  if (!targetName) {
    return html;
  }

  let nextHtml = html;
  const nextCitation = `[Photo: ${targetName}]`;
  const uniquePreviousNames = [...new Set(previousNames)]
    .filter((value) => typeof value === "string")
    .map((value) => value.trim())
    .filter(Boolean)
    .filter((value) => value !== targetName);

  for (const previousName of uniquePreviousNames) {
    nextHtml = replaceTokenVariants(
      nextHtml,
      `[Photo: ${previousName}]`,
      nextCitation,
    );
  }

  return nextHtml;
}

function nowIsoString() {
  return new Date().toISOString();
}

function baseAttachmentLabel(fileName) {
  if (typeof fileName !== "string") {
    return "Untitled photo";
  }

  const trimmed = fileName.trim();

  if (!trimmed) {
    return "Untitled photo";
  }

  return trimmed.slice(0, 140);
}

function normalizeSharePermission(value) {
  return value === "viewer" ? "viewer" : "editor";
}

function normalizeCommentBody(value) {
  if (typeof value !== "string") {
    throw new StoreError("Comment text is required.", 400);
  }

  const trimmed = value.trim();

  if (!trimmed) {
    throw new StoreError("Comment text is required.", 400);
  }

  return trimmed.slice(0, 600);
}

function normalizeSelectedText(value) {
  if (typeof value !== "string") {
    return "General note";
  }

  const trimmed = value.trim();
  return (trimmed || "General note").slice(0, 240);
}

function normalizeCommentStatus(value) {
  return value === "resolved" ? "resolved" : "open";
}

function makeInitialState() {
  return {
    version: 3,
    users: clone(SEED_USERS),
    documents: clone(SEED_DOCS),
    shares: clone(SEED_SHARES),
    attachments: [],
    comments: [],
    versions: [],
  };
}

function normalizeState(raw) {
  const state = {
    version: 3,
    users: Array.isArray(raw?.users) && raw.users.length > 0 ? raw.users : clone(SEED_USERS),
    documents:
      Array.isArray(raw?.documents) && raw.documents.length > 0
        ? raw.documents
        : clone(SEED_DOCS),
    shares: Array.isArray(raw?.shares) ? raw.shares : clone(SEED_SHARES),
    attachments: Array.isArray(raw?.attachments) ? raw.attachments : [],
    comments: Array.isArray(raw?.comments) ? raw.comments : [],
    versions: Array.isArray(raw?.versions) ? raw.versions : [],
  };

  for (const user of SEED_USERS) {
    if (!state.users.some((candidate) => candidate.id === user.id)) {
      state.users.push(user);
    }
  }

  state.shares = state.shares.map((share) => ({
    ...share,
    permission: normalizeSharePermission(share.permission),
  }));

  state.attachments = state.attachments.map((attachment) => {
    const normalizedName = normalizeAttachmentLabel(
      attachment.label,
      baseAttachmentLabel(attachment.fileName),
    );

    return {
      ...attachment,
      label: normalizedName,
      fileName: normalizedName,
    };
  });

  state.comments = state.comments.map((comment) => ({
    ...comment,
    status: comment.status === "resolved" ? "resolved" : "open",
  }));

  return state;
}

function attachmentsForDocument(state, documentId) {
  return state.attachments.filter((attachment) => attachment.documentId === documentId);
}

function commentsForDocument(state, documentId) {
  return state.comments.filter((comment) => comment.documentId === documentId);
}

function versionsForDocument(state, documentId) {
  return state.versions.filter((version) => version.documentId === documentId);
}

function getDocumentRole(state, document, userId) {
  if (document.ownerId === userId) {
    return "owner";
  }

  const share = state.shares.find(
    (item) => item.documentId === document.id && item.userId === userId,
  );

  if (!share) {
    throw new StoreError("You do not have access to that document.", 403);
  }

  return normalizeSharePermission(share.permission);
}

function assertCanEdit(role) {
  if (role === "viewer") {
    throw new StoreError("You have view-only access to that document.", 403);
  }
}

function createVersionSummary(document) {
  return stripHtml(document.contentHtml).slice(0, 140) || "Empty document";
}

function recordVersion(state, document, userId, reason) {
  const lastVersion = [...state.versions]
    .filter((version) => version.documentId === document.id)
    .sort((left, right) => left.createdAt.localeCompare(right.createdAt))
    .at(-1);

  if (
    lastVersion &&
    lastVersion.title === document.title &&
    lastVersion.contentHtml === document.contentHtml &&
    lastVersion.layoutMode === (document.layoutMode ?? "standard") &&
    lastVersion.attachmentSectionTitle ===
      (document.attachmentSectionTitle ?? DEFAULT_ATTACHMENT_SECTION_TITLE)
  ) {
    return;
  }

  state.versions.push({
    id: crypto.randomUUID(),
    documentId: document.id,
    title: document.title,
    contentHtml: document.contentHtml,
    layoutMode: document.layoutMode ?? "standard",
    attachmentSectionTitle:
      document.attachmentSectionTitle ?? DEFAULT_ATTACHMENT_SECTION_TITLE,
    createdAt: document.updatedAt ?? nowIsoString(),
    createdById: userId,
    reason,
    summary: createVersionSummary(document),
  });

  const documentVersions = state.versions
    .filter((version) => version.documentId === document.id)
    .sort((left, right) => left.createdAt.localeCompare(right.createdAt));

  const overflow = documentVersions.length - 20;

  if (overflow > 0) {
    const removalIds = new Set(documentVersions.slice(0, overflow).map((version) => version.id));
    state.versions = state.versions.filter((version) => !removalIds.has(version.id));
  }
}

function toSummary(state, document, currentUserId) {
  const owner = state.users.find((user) => user.id === document.ownerId);
  const attachmentCount = attachmentsForDocument(state, document.id).length;

  return {
    id: document.id,
    title: document.title,
    ownerId: document.ownerId,
    ownerName: owner?.name ?? "Unknown user",
    access: document.ownerId === currentUserId ? "owned" : "shared",
    createdAt: document.createdAt,
    updatedAt: document.updatedAt,
    snippet: stripHtml(document.contentHtml).slice(0, 140) || "Empty document",
    sourceFileName: document.sourceFileName ?? undefined,
    attachmentCount,
    layoutMode: document.layoutMode ?? "standard",
  };
}

function toDetail(state, document, currentUserId) {
  const role = getDocumentRole(state, document, currentUserId);
  const summary = toSummary(state, document, currentUserId);
  const shares = state.shares
    .filter((share) => share.documentId === document.id)
    .map((share) => {
      const user = state.users.find((candidate) => candidate.id === share.userId);
      return {
        id: share.id,
        userId: share.userId,
        userName: user?.name ?? "Unknown user",
        userEmail: user?.email ?? "unknown@example.com",
        permission: share.permission,
        sharedAt: share.createdAt,
      };
    })
    .sort((left, right) => left.userName.localeCompare(right.userName));
  const attachments = attachmentsForDocument(state, document.id)
    .map((attachment) => {
      const uploader = state.users.find((candidate) => candidate.id === attachment.uploadedById);
      const label = normalizeAttachmentLabel(
        attachment.label,
        baseAttachmentLabel(attachment.fileName),
      );
      return {
        id: attachment.id,
        label,
        fileName: attachment.fileName,
        mimeType: attachment.mimeType,
        dataUrl: attachment.dataUrl,
        sizeBytes: attachment.sizeBytes,
        uploadedAt: attachment.uploadedAt,
        uploadedById: attachment.uploadedById,
        uploadedByName: uploader?.name ?? "Unknown user",
      };
    })
    .sort((left, right) => right.uploadedAt.localeCompare(left.uploadedAt));
  const comments = commentsForDocument(state, document.id)
    .map((comment) => {
      const author = state.users.find((candidate) => candidate.id === comment.authorId);
      return {
        id: comment.id,
        body: comment.body,
        selectedText: comment.selectedText,
        status: normalizeCommentStatus(comment.status),
        createdAt: comment.createdAt,
        authorId: comment.authorId,
        authorName: author?.name ?? "Unknown user",
      };
    })
    .sort((left, right) => right.createdAt.localeCompare(left.createdAt));
  const versions = versionsForDocument(state, document.id)
    .map((version) => {
      const author = state.users.find((candidate) => candidate.id === version.createdById);
      return {
        id: version.id,
        title: version.title,
        contentHtml: version.contentHtml,
        layoutMode: version.layoutMode ?? "standard",
        attachmentSectionTitle:
          version.attachmentSectionTitle ?? DEFAULT_ATTACHMENT_SECTION_TITLE,
        createdAt: version.createdAt,
        createdById: version.createdById,
        createdByName: author?.name ?? "Unknown user",
        reason: version.reason ?? "Saved version",
        summary: version.summary ?? (stripHtml(version.contentHtml).slice(0, 140) || "Empty document"),
      };
    })
    .sort((left, right) => right.createdAt.localeCompare(left.createdAt));

  return {
    ...summary,
    contentHtml: document.contentHtml,
    attachmentSectionTitle:
      document.attachmentSectionTitle ?? DEFAULT_ATTACHMENT_SECTION_TITLE,
    canEdit: role !== "viewer",
    canManageAccess: role === "owner",
    shares,
    attachments,
    comments,
    versions,
  };
}

function validateAttachmentPayload(payload) {
  const fileName = payload.fileName?.trim();
  const mimeType = payload.mimeType?.trim().toLowerCase();
  const dataUrl = payload.dataUrl?.trim();

  if (!fileName) {
    throw new StoreError("Attachment file name is required.", 400);
  }

  if (!mimeType || !ALLOWED_ATTACHMENT_TYPES.has(mimeType)) {
    throw new StoreError("Only PNG, JPG, GIF, and WEBP images are supported.", 400);
  }

  if (!dataUrl || !dataUrl.startsWith(`data:${mimeType};base64,`)) {
    throw new StoreError("Attachment content must be a valid image data URL.", 400);
  }

  const base64 = dataUrl.slice(`data:${mimeType};base64,`.length);
  const decoded = Buffer.from(base64, "base64");

  if (decoded.length === 0) {
    throw new StoreError("Attachment content was empty.", 400);
  }

  if (decoded.length > MAX_ATTACHMENT_BYTES) {
    throw new StoreError("Please keep attachments under 1.5 MB.", 413);
  }

  const sizeBytes =
    typeof payload.sizeBytes === "number" && Number.isFinite(payload.sizeBytes)
      ? Math.max(0, Math.floor(payload.sizeBytes))
      : decoded.length;

  return {
    label: baseAttachmentLabel(fileName),
    fileName: fileName.slice(0, 140),
    mimeType,
    dataUrl,
    sizeBytes: Math.min(sizeBytes, decoded.length),
  };
}

function normalizeLayoutMode(value) {
  return ALLOWED_LAYOUT_MODES.has(value) ? value : "standard";
}

function normalizeAttachmentSectionTitle(value) {
  if (typeof value !== "string") {
    return DEFAULT_ATTACHMENT_SECTION_TITLE;
  }

  const trimmed = value.trim();
  return trimmed ? trimmed.slice(0, 80) : DEFAULT_ATTACHMENT_SECTION_TITLE;
}

function normalizeAttachmentLabel(value, fallback) {
  const safeFallback = typeof fallback === "string" && fallback.trim() ? fallback : "Untitled photo";

  if (typeof value !== "string") {
    return safeFallback.slice(0, 140);
  }

  const trimmed = value.trim();
  return (trimmed || safeFallback).slice(0, 140);
}

function hasDocumentAccess(state, documentId, userId) {
  const document = state.documents.find((item) => item.id === documentId);

  if (!document) {
    throw new StoreError("Document not found.", 404);
  }

  getDocumentRole(state, document, userId);
  return document;
}

export function createStore({ dataFile }) {
  let cache = null;
  let queue = Promise.resolve();

  async function persist(state) {
    cache = state;
    await mkdir(path.dirname(dataFile), { recursive: true });
    await writeFile(dataFile, `${JSON.stringify(state, null, 2)}\n`, "utf8");
  }

  async function loadState() {
    if (cache) {
      return cache;
    }

    try {
      const raw = await readFile(dataFile, "utf8");
      cache = normalizeState(JSON.parse(raw));
    } catch (error) {
      if (error?.code === "ENOENT") {
        cache = makeInitialState();
        await persist(cache);
      } else {
        throw error;
      }
    }

    return cache;
  }

  function runExclusive(task) {
    const nextTask = queue.then(task, task);
    queue = nextTask.then(
      () => undefined,
      () => undefined,
    );
    return nextTask;
  }

  return {
    getUsers() {
      return runExclusive(async () => {
        const state = await loadState();
        return { users: clone(state.users) };
      });
    },

    listDocumentsForUser(userId) {
      return runExclusive(async () => {
        const state = await loadState();
        const hasUser = state.users.some((user) => user.id === userId);

        if (!hasUser) {
          throw new StoreError("Unknown demo user.", 401);
        }

        const owned = state.documents
          .filter((document) => document.ownerId === userId)
          .map((document) => toSummary(state, document, userId))
          .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt));

        const sharedDocumentIds = new Set(
          state.shares
            .filter((share) => share.userId === userId)
            .map((share) => share.documentId),
        );

        const shared = state.documents
          .filter((document) => document.ownerId !== userId)
          .filter((document) => sharedDocumentIds.has(document.id))
          .map((document) => toSummary(state, document, userId))
          .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt));

        return { owned, shared };
      });
    },

    getDocumentForUser(userId, documentId) {
      return runExclusive(async () => {
        const state = await loadState();
        const document = hasDocumentAccess(state, documentId, userId);
        return toDetail(state, document, userId);
      });
    },

    createDocument(userId, payload) {
      return runExclusive(async () => {
        const state = await loadState();
        const owner = state.users.find((user) => user.id === userId);

        if (!owner) {
          throw new StoreError("Unknown demo user.", 401);
        }

        const timestamp = nowIsoString();
        const document = {
          id: crypto.randomUUID(),
          ownerId: userId,
          title: payload.title.trim() || "Untitled document",
          contentHtml: sanitizeHtml(payload.contentHtml),
          layoutMode: normalizeLayoutMode(payload.layoutMode),
          attachmentSectionTitle: normalizeAttachmentSectionTitle(
            payload.attachmentSectionTitle,
          ),
          sourceFileName: payload.sourceFileName?.trim() || null,
          createdAt: timestamp,
          updatedAt: timestamp,
          lastEditedById: userId,
        };

        state.documents.push(document);
        recordVersion(state, document, userId, "Created document");
        await persist(state);

        return toDetail(state, document, userId);
      });
    },

    updateDocument(userId, documentId, payload) {
      return runExclusive(async () => {
        const state = await loadState();
        const document = hasDocumentAccess(state, documentId, userId);
        assertCanEdit(getDocumentRole(state, document, userId));

        document.title = payload.title.trim() || "Untitled document";
        document.contentHtml = sanitizeHtml(payload.contentHtml);
        document.layoutMode = normalizeLayoutMode(payload.layoutMode);
        document.attachmentSectionTitle = normalizeAttachmentSectionTitle(
          payload.attachmentSectionTitle,
        );
        document.updatedAt = nowIsoString();
        document.lastEditedById = userId;
        recordVersion(state, document, userId, "Edited document");

        await persist(state);

        return toDetail(state, document, userId);
      });
    },

    shareDocument(ownerId, documentId, email, permission = "editor") {
      return runExclusive(async () => {
        const state = await loadState();
        const document = state.documents.find((item) => item.id === documentId);

        if (!document) {
          throw new StoreError("Document not found.", 404);
        }

        if (document.ownerId !== ownerId) {
          throw new StoreError("Only the document owner can share access.", 403);
        }

        const user = state.users.find(
          (candidate) => candidate.email.toLowerCase() === email.toLowerCase(),
        );

        if (!user) {
          throw new StoreError("That email does not match a seeded demo user.", 404);
        }

        if (user.id === ownerId) {
          throw new StoreError("Owners already have access to their own documents.", 400);
        }

        const existingShare = state.shares.find(
          (share) => share.documentId === documentId && share.userId === user.id,
        );

        if (existingShare) {
          throw new StoreError("That user already has access.", 409);
        }

        state.shares.push({
          id: crypto.randomUUID(),
          documentId,
          userId: user.id,
          permission: normalizeSharePermission(permission),
          sharedById: ownerId,
          createdAt: nowIsoString(),
        });

        document.updatedAt = nowIsoString();

        await persist(state);

        return toDetail(state, document, ownerId);
      });
    },

    updateSharePermission(ownerId, documentId, shareId, permission) {
      return runExclusive(async () => {
        const state = await loadState();
        const document = state.documents.find((item) => item.id === documentId);

        if (!document) {
          throw new StoreError("Document not found.", 404);
        }

        if (document.ownerId !== ownerId) {
          throw new StoreError("Only the document owner can update permissions.", 403);
        }

        const share = state.shares.find(
          (item) => item.id === shareId && item.documentId === documentId,
        );

        if (!share) {
          throw new StoreError("Share record not found.", 404);
        }

        share.permission = normalizeSharePermission(permission);
        document.updatedAt = nowIsoString();
        await persist(state);

        return toDetail(state, document, ownerId);
      });
    },

    addAttachment(userId, documentId, payload) {
      return runExclusive(async () => {
        const state = await loadState();
        const document = hasDocumentAccess(state, documentId, userId);
        assertCanEdit(getDocumentRole(state, document, userId));
        const attachment = validateAttachmentPayload(payload);

        state.attachments.push({
          id: crypto.randomUUID(),
          documentId,
          label: attachment.label,
          fileName: attachment.fileName,
          mimeType: attachment.mimeType,
          dataUrl: attachment.dataUrl,
          sizeBytes: attachment.sizeBytes,
          uploadedById: userId,
          uploadedAt: nowIsoString(),
        });

        document.updatedAt = nowIsoString();
        document.lastEditedById = userId;
        recordVersion(state, document, userId, "Attached photo");

        await persist(state);

        return toDetail(state, document, userId);
      });
    },

    renameAttachment(userId, documentId, attachmentId, label) {
      return runExclusive(async () => {
        const state = await loadState();
        const document = hasDocumentAccess(state, documentId, userId);
        assertCanEdit(getDocumentRole(state, document, userId));
        const attachment = state.attachments.find(
          (item) => item.id === attachmentId && item.documentId === documentId,
        );

        if (!attachment) {
          throw new StoreError("Attachment not found.", 404);
        }

        const previousNames = [attachment.label, attachment.fileName];
        const nextName = normalizeAttachmentLabel(label, attachment.fileName);
        attachment.label = nextName;
        attachment.fileName = nextName;
        document.contentHtml = replaceAttachmentCitationsInHtml(
          document.contentHtml,
          previousNames,
          nextName,
        );
        document.updatedAt = nowIsoString();
        document.lastEditedById = userId;
        recordVersion(state, document, userId, "Renamed photo");

        await persist(state);

        return toDetail(state, document, userId);
      });
    },

    addComment(userId, documentId, payload) {
      return runExclusive(async () => {
        const state = await loadState();
        const document = hasDocumentAccess(state, documentId, userId);
        assertCanEdit(getDocumentRole(state, document, userId));

        state.comments.push({
          id: crypto.randomUUID(),
          documentId,
          body: normalizeCommentBody(payload.body),
          selectedText: normalizeSelectedText(payload.selectedText),
          status: "open",
          authorId: userId,
          createdAt: nowIsoString(),
        });

        document.updatedAt = nowIsoString();
        document.lastEditedById = userId;
        await persist(state);

        return toDetail(state, document, userId);
      });
    },

    updateCommentStatus(userId, documentId, commentId, status) {
      return runExclusive(async () => {
        const state = await loadState();
        const document = hasDocumentAccess(state, documentId, userId);
        assertCanEdit(getDocumentRole(state, document, userId));
        const comment = state.comments.find(
          (item) => item.id === commentId && item.documentId === documentId,
        );

        if (!comment) {
          throw new StoreError("Comment not found.", 404);
        }

        comment.status = normalizeCommentStatus(status);
        document.updatedAt = nowIsoString();
        document.lastEditedById = userId;
        await persist(state);

        return toDetail(state, document, userId);
      });
    },

    deleteAttachment(userId, documentId, attachmentId) {
      return runExclusive(async () => {
        const state = await loadState();
        const document = hasDocumentAccess(state, documentId, userId);
        assertCanEdit(getDocumentRole(state, document, userId));
        const attachmentIndex = state.attachments.findIndex(
          (item) => item.id === attachmentId && item.documentId === documentId,
        );

        if (attachmentIndex === -1) {
          throw new StoreError("Attachment not found.", 404);
        }

        state.attachments.splice(attachmentIndex, 1);
        document.updatedAt = nowIsoString();
        document.lastEditedById = userId;
        recordVersion(state, document, userId, "Removed photo");

        await persist(state);

        return toDetail(state, document, userId);
      });
    },

    restoreVersion(userId, documentId, versionId) {
      return runExclusive(async () => {
        const state = await loadState();
        const document = hasDocumentAccess(state, documentId, userId);
        assertCanEdit(getDocumentRole(state, document, userId));
        const version = state.versions.find(
          (item) => item.id === versionId && item.documentId === documentId,
        );

        if (!version) {
          throw new StoreError("Version not found.", 404);
        }

        document.title = version.title;
        document.contentHtml = version.contentHtml;
        document.layoutMode = normalizeLayoutMode(version.layoutMode);
        document.attachmentSectionTitle = normalizeAttachmentSectionTitle(
          version.attachmentSectionTitle,
        );
        document.updatedAt = nowIsoString();
        document.lastEditedById = userId;
        recordVersion(state, document, userId, "Restored version");
        await persist(state);

        return toDetail(state, document, userId);
      });
    },
  };
}
