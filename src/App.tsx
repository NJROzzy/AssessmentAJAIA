import { useEffect, useRef, useState } from "react";
import "./App.css";
import { api, ApiError, setDemoUserId } from "./api";
import { fileToImportedDocument } from "./lib/importers";
import { RichTextEditor, type RichTextEditorHandle } from "./components/RichTextEditor";
import type {
  AttachmentRecord,
  CommentRecord,
  DocumentDetail,
  DocumentGroups,
  DocumentLayoutMode,
  DocumentSummary,
  PresenceRecord,
  SharePermission,
  User,
  VersionRecord,
} from "./types";

const ACTIVE_USER_STORAGE_KEY = "ajaia_active_demo_user";
const DEFAULT_DOCUMENT_HTML =
  "<p>Start typing, add structure with headings, and share the draft when it is ready.</p>";
const MAX_ATTACHMENT_BYTES = 1_500_000;
const DEFAULT_ATTACHMENT_SECTION_TITLE = "Photos and supporting visuals";

type Notice = {
  tone: "error" | "success";
  text: string;
} | null;

type SaveState = "idle" | "saving" | "saved" | "error";

function formatTimestamp(value: string) {
  return new Intl.DateTimeFormat("en-US", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(value));
}

function formatFileSize(sizeBytes: number) {
  if (sizeBytes < 1024) {
    return `${sizeBytes} B`;
  }

  if (sizeBytes < 1024 * 1024) {
    return `${(sizeBytes / 1024).toFixed(1)} KB`;
  }

  return `${(sizeBytes / (1024 * 1024)).toFixed(1)} MB`;
}

function attachmentCountLabel(count: number) {
  return `${count} attachment${count === 1 ? "" : "s"}`;
}

function attachmentDisplayName(attachment: Pick<AttachmentRecord, "label" | "fileName">) {
  const label = attachment.label?.trim();

  if (label) {
    return label;
  }

  const fileName = attachment.fileName?.trim();

  if (!fileName) {
    return "Untitled photo";
  }

  return fileName;
}

function escapeHtmlText(value: string) {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function replaceTokenVariants(source: string, fromToken: string, toToken: string) {
  let next = source.split(fromToken).join(toToken);
  const escapedFrom = escapeHtmlText(fromToken);
  const escapedTo = escapeHtmlText(toToken);

  if (escapedFrom !== fromToken || escapedTo !== toToken) {
    next = next.split(escapedFrom).join(escapedTo);
  }

  return next;
}

function replaceAttachmentCitationsInHtml(
  html: string,
  previousNames: string[],
  nextName: string,
) {
  const targetName = nextName.trim();

  if (!targetName) {
    return html;
  }

  let nextHtml = html;
  const nextCitation = `[Photo: ${targetName}]`;
  const uniquePreviousNames = [...new Set(previousNames)]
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

function readFileAsDataUrl(file: File) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();

    reader.onload = () => {
      if (typeof reader.result === "string") {
        resolve(reader.result);
        return;
      }

      reject(new Error("Attachment data could not be read."));
    };

    reader.onerror = () => {
      reject(reader.error ?? new Error("Attachment data could not be read."));
    };

    reader.readAsDataURL(file);
  });
}

function initialsFor(name: string) {
  return name
    .split(/\s+/)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("")
    .slice(0, 2);
}

function summaryBadge(summary: DocumentSummary) {
  return summary.access === "owned" ? "Owned" : `Shared by ${summary.ownerName}`;
}

function sortUserEmails(users: User[], currentUserId: string, document: DocumentDetail | null) {
  const taken = new Set(document?.shares.map((share) => share.userEmail) ?? []);
  return users
    .filter((user) => user.id !== currentUserId)
    .filter((user) => !taken.has(user.email))
    .map((user) => user.email)
    .sort((left, right) => left.localeCompare(right));
}

function formatPresenceLabel(activity: "viewing" | "editing") {
  return activity === "editing" ? "editing now" : "viewing now";
}

function downloadBlob(filename: string, content: BlobPart, type: string) {
  const blob = new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

function markdownFromHtml(html: string) {
  const parser = new DOMParser();
  const document = parser.parseFromString(html, "text/html");

  function inline(node: ChildNode): string {
    if (node.nodeType === Node.TEXT_NODE) {
      return node.textContent ?? "";
    }

    if (node.nodeType !== Node.ELEMENT_NODE) {
      return "";
    }

    const element = node as HTMLElement;
    const text = Array.from(element.childNodes).map(inline).join("");

    switch (element.tagName.toLowerCase()) {
      case "strong":
      case "b":
        return `**${text}**`;
      case "em":
      case "i":
        return `*${text}*`;
      case "code":
        return `\`${text}\``;
      case "a":
        return `[${text}](${element.getAttribute("href") ?? "#"})`;
      case "br":
        return "  \n";
      default:
        return text;
    }
  }

  function block(node: ChildNode, depth = 0): string {
    if (node.nodeType === Node.TEXT_NODE) {
      const text = (node.textContent ?? "").trim();
      return text ? `${text}\n\n` : "";
    }

    if (node.nodeType !== Node.ELEMENT_NODE) {
      return "";
    }

    const element = node as HTMLElement;
    const tag = element.tagName.toLowerCase();
    const children = Array.from(element.childNodes);
    const inlineText = children.map(inline).join("").trim();

    switch (tag) {
      case "h1":
        return `# ${inlineText}\n\n`;
      case "h2":
        return `## ${inlineText}\n\n`;
      case "h3":
        return `### ${inlineText}\n\n`;
      case "p":
        return `${children.map(inline).join("").trim()}\n\n`;
      case "blockquote":
        return `${inlineText
          .split("\n")
          .filter(Boolean)
          .map((line) => `> ${line}`)
          .join("\n")}\n\n`;
      case "ul":
        return children
          .filter((child) => child.nodeType === Node.ELEMENT_NODE)
          .map((child) => `${"  ".repeat(depth)}- ${inline(child).trim()}\n`)
          .join("") + "\n";
      case "ol":
        return children
          .filter((child) => child.nodeType === Node.ELEMENT_NODE)
          .map((child, index) => `${"  ".repeat(depth)}${index + 1}. ${inline(child).trim()}\n`)
          .join("") + "\n";
      case "pre":
        return `\`\`\`\n${element.textContent?.trim() ?? ""}\n\`\`\`\n\n`;
      case "hr":
        return "---\n\n";
      default:
        return children.map((child) => block(child, depth)).join("");
    }
  }

  return Array.from(document.body.childNodes)
    .map((node) => block(node))
    .join("")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function printDocument(title: string, html: string) {
  const printWindow = window.open("", "_blank", "noopener,noreferrer,width=960,height=720");

  if (!printWindow) {
    throw new Error("Your browser blocked the print window.");
  }

  printWindow.document.write(`<!doctype html>
<html>
  <head>
    <title>${escapeHtmlText(title || "Untitled document")}</title>
    <style>
      body { font-family: Georgia, serif; padding: 40px; color: #241c11; line-height: 1.7; }
      h1, h2, h3 { line-height: 1.2; }
      blockquote { margin: 24px 0; padding-left: 16px; border-left: 4px solid #9db8bd; color: #4b4438; }
      hr { border: none; border-top: 1px solid #d7d2ca; margin: 32px 0; }
      img { max-width: 100%; }
    </style>
  </head>
  <body>
    <h1>${escapeHtmlText(title || "Untitled document")}</h1>
    ${html}
  </body>
</html>`);
  printWindow.document.close();
  printWindow.focus();
  printWindow.print();
}

function App() {
  const [users, setUsers] = useState<User[]>([]);
  const [currentUserId, setCurrentUserId] = useState("");
  const [documents, setDocuments] = useState<DocumentGroups>({
    owned: [],
    shared: [],
  });
  const [activeDocument, setActiveDocument] = useState<DocumentDetail | null>(null);
  const [draftTitle, setDraftTitle] = useState("");
  const [draftContent, setDraftContent] = useState(DEFAULT_DOCUMENT_HTML);
  const [layoutMode, setLayoutMode] = useState<DocumentLayoutMode>("standard");
  const [attachmentSectionTitle, setAttachmentSectionTitle] = useState(
    DEFAULT_ATTACHMENT_SECTION_TITLE,
  );
  const [workspaceLoading, setWorkspaceLoading] = useState(true);
  const [documentLoading, setDocumentLoading] = useState(false);
  const [createLoading, setCreateLoading] = useState(false);
  const [importLoading, setImportLoading] = useState(false);
  const [attachmentLoading, setAttachmentLoading] = useState(false);
  const [attachmentActionLoadingId, setAttachmentActionLoadingId] = useState<string | null>(null);
  const [shareLoading, setShareLoading] = useState(false);
  const [sharePermission, setSharePermission] = useState<SharePermission>("editor");
  const [sharePermissionLoadingId, setSharePermissionLoadingId] = useState<string | null>(null);
  const [activeUsers, setActiveUsers] = useState<PresenceRecord[]>([]);
  const [commentDraft, setCommentDraft] = useState("");
  const [commentSelection, setCommentSelection] = useState("");
  const [commentLoading, setCommentLoading] = useState(false);
  const [commentActionLoadingId, setCommentActionLoadingId] = useState<string | null>(null);
  const [versionActionLoadingId, setVersionActionLoadingId] = useState<string | null>(null);
  const [saveState, setSaveState] = useState<SaveState>("idle");
  const [shareEmail, setShareEmail] = useState("");
  const [notice, setNotice] = useState<Notice>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const attachmentInputRef = useRef<HTMLInputElement | null>(null);
  const editorRef = useRef<RichTextEditorHandle | null>(null);
  const activeDocumentIdRef = useRef<string | null>(null);
  const lastSavedRef = useRef({
    id: "",
    title: "",
    contentHtml: "",
    layoutMode: "standard" as DocumentLayoutMode,
    attachmentSectionTitle: DEFAULT_ATTACHMENT_SECTION_TITLE,
  });
  const activeDocumentId = activeDocument?.id ?? null;
  const activeDocumentCanEdit = activeDocument?.canEdit ?? false;

  function applyDocumentDetailState(document: DocumentDetail) {
    setActiveDocument(document);
    setDraftTitle(document.title);
    setDraftContent(document.contentHtml);
    setLayoutMode(document.layoutMode);
    setAttachmentSectionTitle(document.attachmentSectionTitle);
    lastSavedRef.current = {
      id: document.id,
      title: document.title,
      contentHtml: document.contentHtml,
      layoutMode: document.layoutMode,
      attachmentSectionTitle: document.attachmentSectionTitle,
    };
  }

  useEffect(() => {
    activeDocumentIdRef.current = activeDocument?.id ?? null;
  }, [activeDocument?.id]);

  useEffect(() => {
    let cancelled = false;

    async function loadUsers() {
      try {
        const response = await api.listUsers();
        if (cancelled) {
          return;
        }

        setUsers(response.users);

        const storedId = window.localStorage.getItem(ACTIVE_USER_STORAGE_KEY);
        const nextUser =
          response.users.find((user) => user.id === storedId) ?? response.users[0] ?? null;

        if (nextUser) {
          setCurrentUserId(nextUser.id);
        }
      } catch {
        if (!cancelled) {
          setNotice({
            tone: "error",
            text: "Unable to load demo users. Make sure the API server is running.",
          });
          setWorkspaceLoading(false);
        }
      }
    }

    void loadUsers();

    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!currentUserId) {
      return;
    }

    setDemoUserId(currentUserId);
    window.localStorage.setItem(ACTIVE_USER_STORAGE_KEY, currentUserId);
    void refreshWorkspace();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentUserId]);

  useEffect(() => {
    if (!activeDocument || !activeDocument.canEdit) {
      return;
    }

    const nothingChanged =
      lastSavedRef.current.id === activeDocument.id &&
      lastSavedRef.current.title === draftTitle &&
      lastSavedRef.current.contentHtml === draftContent &&
      lastSavedRef.current.layoutMode === layoutMode &&
      lastSavedRef.current.attachmentSectionTitle === attachmentSectionTitle;

    if (nothingChanged) {
      return;
    }

    setSaveState("saving");

    const timeoutId = window.setTimeout(async () => {
      try {
        const updated = await api.updateDocument(activeDocument.id, {
          title: draftTitle,
          contentHtml: draftContent,
          layoutMode,
          attachmentSectionTitle,
        });

        lastSavedRef.current = {
          id: updated.id,
          title: updated.title,
          contentHtml: updated.contentHtml,
          layoutMode: updated.layoutMode,
          attachmentSectionTitle: updated.attachmentSectionTitle,
        };

        if (activeDocumentIdRef.current === updated.id) {
          setActiveDocument(updated);
          setDraftTitle(updated.title);
          setDraftContent(updated.contentHtml);
          setLayoutMode(updated.layoutMode);
          setAttachmentSectionTitle(updated.attachmentSectionTitle);
        }

        syncSummary(updated);
        setSaveState("saved");
      } catch (error) {
        setSaveState("error");
        setNotice({
          tone: "error",
          text:
            error instanceof ApiError
              ? error.message
              : "We could not save your latest changes.",
        });
      }
    }, 450);

    return () => {
      window.clearTimeout(timeoutId);
    };
  }, [draftContent, draftTitle, layoutMode, attachmentSectionTitle, activeDocument]);

  useEffect(() => {
    if (!activeDocumentId || !currentUserId) {
      setActiveUsers([]);
      return;
    }

    const documentId = activeDocumentId;
    const activity = activeDocumentCanEdit ? "editing" : "viewing";
    let cancelled = false;

    async function heartbeat() {
      try {
        const response = await api.heartbeatPresence(documentId, { activity });

        if (!cancelled && activeDocumentIdRef.current === documentId) {
          setActiveUsers(response.activeUsers);
        }
      } catch {
        if (!cancelled) {
          setActiveUsers([]);
        }
      }
    }

    void heartbeat();
    const intervalId = window.setInterval(() => {
      void heartbeat();
    }, 10_000);

    return () => {
      cancelled = true;
      window.clearInterval(intervalId);
    };
  }, [activeDocumentCanEdit, activeDocumentId, currentUserId]);

  async function refreshWorkspace(preferredDocumentId?: string) {
    setWorkspaceLoading(true);
    setNotice(null);

    try {
      const response = await api.listDocuments();
      setDocuments(response);

      const firstAvailableDocument =
        response.owned[0]?.id ?? response.shared[0]?.id ?? null;

      const nextDocumentId =
        preferredDocumentId && hasDocument(response, preferredDocumentId)
          ? preferredDocumentId
          : activeDocumentIdRef.current && hasDocument(response, activeDocumentIdRef.current)
            ? activeDocumentIdRef.current
            : firstAvailableDocument;

      if (nextDocumentId) {
        await openDocument(nextDocumentId, { force: true });
      } else {
        setActiveDocument(null);
        setDraftTitle("");
        setDraftContent(DEFAULT_DOCUMENT_HTML);
        setLayoutMode("standard");
        setAttachmentSectionTitle(DEFAULT_ATTACHMENT_SECTION_TITLE);
        setCommentDraft("");
        setCommentSelection("");
        setActiveUsers([]);
        lastSavedRef.current = {
          id: "",
          title: "",
          contentHtml: DEFAULT_DOCUMENT_HTML,
          layoutMode: "standard",
          attachmentSectionTitle: DEFAULT_ATTACHMENT_SECTION_TITLE,
        };
      }
    } catch (error) {
      setNotice({
        tone: "error",
        text:
          error instanceof ApiError
            ? error.message
            : "Unable to load documents right now.",
      });
    } finally {
      setWorkspaceLoading(false);
    }
  }

  async function openDocument(
    documentId: string,
    options: { force?: boolean } = {},
  ) {
    if (!options.force && activeDocumentIdRef.current === documentId && activeDocument) {
      return;
    }

    setDocumentLoading(true);
    setNotice(null);

    try {
      const response = await api.getDocument(documentId);
      applyDocumentDetailState(response);
      setShareEmail("");
      setSharePermission("editor");
      setCommentDraft("");
      setCommentSelection("");
      setSaveState("saved");
    } catch (error) {
      setNotice({
        tone: "error",
        text:
          error instanceof ApiError
            ? error.message
            : "Unable to open that document.",
      });
    } finally {
      setDocumentLoading(false);
    }
  }

  function syncSummary(document: DocumentDetail) {
    setDocuments((current) => ({
      owned: syncSummaryList(current.owned, document),
      shared: syncSummaryList(current.shared, document),
    }));
  }

  async function handleCreateDocument() {
    setCreateLoading(true);
    setNotice(null);

    try {
      const created = await api.createDocument({
        title: "Untitled document",
        contentHtml: DEFAULT_DOCUMENT_HTML,
        layoutMode: "standard",
        attachmentSectionTitle: DEFAULT_ATTACHMENT_SECTION_TITLE,
      });

      await refreshWorkspace(created.id);
    } catch (error) {
      setNotice({
        tone: "error",
        text:
          error instanceof ApiError
            ? error.message
            : "Unable to create a new document.",
      });
    } finally {
      setCreateLoading(false);
    }
  }

  async function handleImportFile(file: File) {
    const extension = file.name.split(".").pop()?.toLowerCase() ?? "";

    if (!["txt", "md"].includes(extension)) {
      setNotice({
        tone: "error",
        text: "Only .txt and .md files are supported for import.",
      });
      return;
    }

    if (file.size > 300_000) {
      setNotice({
        tone: "error",
        text: "Please keep imported files under 300 KB for this demo.",
      });
      return;
    }

    setImportLoading(true);
    setNotice(null);

    try {
      const text = await file.text();
      const imported = fileToImportedDocument(file.name, text);
      const created = await api.createDocument({
        title: imported.title,
        contentHtml: imported.contentHtml,
        layoutMode: "standard",
        attachmentSectionTitle: DEFAULT_ATTACHMENT_SECTION_TITLE,
        sourceFileName: file.name,
      });

      await refreshWorkspace(created.id);
      setNotice({
        tone: "success",
        text: `${file.name} was imported into a new editable document.`,
      });
    } catch (error) {
      setNotice({
        tone: "error",
        text:
          error instanceof ApiError
            ? error.message
            : "We could not import that file.",
      });
    } finally {
      setImportLoading(false);
      if (fileInputRef.current) {
        fileInputRef.current.value = "";
      }
    }
  }

  async function handleAttachmentFile(file: File) {
    if (!activeDocument || !activeDocument.canEdit) {
      return;
    }

    const mimeType = file.type.toLowerCase();

    if (!["image/gif", "image/jpeg", "image/png", "image/webp"].includes(mimeType)) {
      setNotice({
        tone: "error",
        text: "Only PNG, JPG, GIF, and WEBP image attachments are supported.",
      });
      return;
    }

    if (file.size > MAX_ATTACHMENT_BYTES) {
      setNotice({
        tone: "error",
        text: "Please keep image attachments under 1.5 MB for this demo.",
      });
      return;
    }

    setAttachmentLoading(true);
    setNotice(null);

    try {
      const dataUrl = await readFileAsDataUrl(file);
      const updated = await api.addAttachment(activeDocument.id, {
        fileName: file.name,
        mimeType,
        dataUrl,
        sizeBytes: file.size,
      });

      applyDocumentDetailState(updated);
      syncSummary(updated);
      setSaveState("saved");
      setNotice({
        tone: "success",
        text: `${file.name} was attached to ${updated.title}.`,
      });
    } catch (error) {
      setNotice({
        tone: "error",
        text:
          error instanceof ApiError
            ? error.message
            : "We could not upload that image attachment.",
      });
    } finally {
      setAttachmentLoading(false);
      if (attachmentInputRef.current) {
        attachmentInputRef.current.value = "";
      }
    }
  }

  async function handleShare() {
    if (!activeDocument || !shareEmail.trim() || !activeDocument.canManageAccess) {
      return;
    }

    setShareLoading(true);
    setNotice(null);

    try {
      const updated = await api.shareDocument(activeDocument.id, {
        email: shareEmail.trim(),
        permission: sharePermission,
      });

      applyDocumentDetailState(updated);
      syncSummary(updated);
      setShareEmail("");
      setSharePermission("editor");
      setNotice({
        tone: "success",
        text: `Access granted to ${shareEmail.trim()} as ${sharePermission}.`,
      });
    } catch (error) {
      setNotice({
        tone: "error",
        text:
          error instanceof ApiError
            ? error.message
            : "We could not share that document.",
      });
    } finally {
      setShareLoading(false);
    }
  }

  async function handleUpdateSharePermission(shareId: string, permission: SharePermission) {
    if (!activeDocument || !activeDocument.canManageAccess) {
      return;
    }

    setSharePermissionLoadingId(shareId);
    setNotice(null);

    try {
      const updated = await api.updateSharePermission(activeDocument.id, shareId, {
        permission,
      });

      applyDocumentDetailState(updated);
      syncSummary(updated);
      setNotice({
        tone: "success",
        text: `Access updated to ${permission}.`,
      });
    } catch (error) {
      setNotice({
        tone: "error",
        text:
          error instanceof ApiError
            ? error.message
            : "We could not update that permission.",
      });
    } finally {
      setSharePermissionLoadingId(null);
    }
  }

  async function handleRenameAttachment(attachmentId: string, label: string) {
    if (!activeDocument || !activeDocument.canEdit) {
      return;
    }

    const attachment = activeDocument.attachments.find((item) => item.id === attachmentId);
    const previousNames = attachment
      ? [attachmentDisplayName(attachment), attachment.fileName]
      : [];

    setAttachmentActionLoadingId(attachmentId);
    setNotice(null);

    try {
      const updated = await api.renameAttachment(activeDocument.id, attachmentId, {
        label,
      });
      const renamedAttachment = updated.attachments.find((item) => item.id === attachmentId);
      const nextName = renamedAttachment ? attachmentDisplayName(renamedAttachment) : label.trim();
      const nextDraftContent = replaceAttachmentCitationsInHtml(
        draftContent,
        previousNames,
        nextName,
      );

      applyDocumentDetailState({
        ...updated,
        contentHtml: nextDraftContent,
      });
      setDraftContent(nextDraftContent);
      syncSummary(updated);
      setSaveState("saved");
      setNotice({
        tone: "success",
        text: "Attachment name updated, and document citations were refreshed.",
      });
    } catch (error) {
      setNotice({
        tone: "error",
        text:
          error instanceof ApiError
            ? error.message
            : "We could not rename that attachment.",
      });
    } finally {
      setAttachmentActionLoadingId(null);
    }
  }

  async function handleDeleteAttachment(attachmentId: string) {
    if (!activeDocument || !activeDocument.canEdit) {
      return;
    }

    setAttachmentActionLoadingId(attachmentId);
    setNotice(null);

    try {
      const updated = await api.deleteAttachment(activeDocument.id, attachmentId);

      applyDocumentDetailState(updated);
      syncSummary(updated);
      setSaveState("saved");
      setNotice({
        tone: "success",
        text: "Attachment removed.",
      });
    } catch (error) {
      setNotice({
        tone: "error",
        text:
          error instanceof ApiError
            ? error.message
            : "We could not delete that attachment.",
      });
    } finally {
      setAttachmentActionLoadingId(null);
    }
  }

  function handleCaptureCommentSelection() {
    if (!activeDocument?.canEdit) {
      return;
    }

    const selectedText = editorRef.current?.getSelectedText().trim() ?? "";

    if (!selectedText) {
      setNotice({
        tone: "error",
        text: "Select some text in the document before adding a comment.",
      });
      return;
    }

    setCommentSelection(selectedText);
    setCommentDraft("");
    setNotice(null);
  }

  async function handleAddComment() {
    if (!activeDocument || !activeDocument.canEdit || !commentDraft.trim()) {
      return;
    }

    setCommentLoading(true);
    setNotice(null);

    try {
      const updated = await api.addComment(activeDocument.id, {
        body: commentDraft.trim(),
        selectedText: commentSelection,
      });

      applyDocumentDetailState(updated);
      syncSummary(updated);
      setCommentDraft("");
      setCommentSelection("");
      setNotice({
        tone: "success",
        text: "Comment added.",
      });
    } catch (error) {
      setNotice({
        tone: "error",
        text:
          error instanceof ApiError
            ? error.message
            : "We could not add that comment.",
      });
    } finally {
      setCommentLoading(false);
    }
  }

  async function handleUpdateCommentStatus(
    commentId: string,
    status: "open" | "resolved",
  ) {
    if (!activeDocument || !activeDocument.canEdit) {
      return;
    }

    setCommentActionLoadingId(commentId);
    setNotice(null);

    try {
      const updated = await api.updateCommentStatus(activeDocument.id, commentId, {
        status,
      });

      applyDocumentDetailState(updated);
      syncSummary(updated);
      setNotice({
        tone: "success",
        text: status === "resolved" ? "Comment resolved." : "Comment reopened.",
      });
    } catch (error) {
      setNotice({
        tone: "error",
        text:
          error instanceof ApiError
            ? error.message
            : "We could not update that comment.",
      });
    } finally {
      setCommentActionLoadingId(null);
    }
  }

  async function handleRestoreVersion(versionId: string) {
    if (!activeDocument || !activeDocument.canEdit) {
      return;
    }

    setVersionActionLoadingId(versionId);
    setNotice(null);

    try {
      const updated = await api.restoreVersion(activeDocument.id, versionId);

      applyDocumentDetailState(updated);
      syncSummary(updated);
      setNotice({
        tone: "success",
        text: "Version restored.",
      });
    } catch (error) {
      setNotice({
        tone: "error",
        text:
          error instanceof ApiError
            ? error.message
            : "We could not restore that version.",
      });
    } finally {
      setVersionActionLoadingId(null);
    }
  }

  function handleCiteAttachment(attachment: AttachmentRecord) {
    if (!activeDocument?.canEdit) {
      return;
    }

    const photoName = attachmentDisplayName(attachment);
    editorRef.current?.insertAttachmentCitation(photoName);
    setNotice({
      tone: "success",
      text: `Inserted a photo citation for "${photoName}" into the document.`,
    });
  }

  function handleExportMarkdown() {
    if (!activeDocument) {
      return;
    }

    const markdown = markdownFromHtml(draftContent);
    const safeName = (draftTitle.trim() || "untitled-document")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "");

    downloadBlob(`${safeName || "untitled-document"}.md`, markdown, "text/markdown;charset=utf-8");
  }

  function handleExportPdf() {
    if (!activeDocument) {
      return;
    }

    try {
      printDocument(draftTitle, draftContent);
    } catch (error) {
      setNotice({
        tone: "error",
        text: error instanceof Error ? error.message : "We could not open the print dialog.",
      });
    }
  }

  const currentUser = users.find((user) => user.id === currentUserId) ?? null;
  const shareCandidates = sortUserEmails(users, currentUserId, activeDocument);
  const canEdit = activeDocument?.canEdit ?? false;

  return (
    <div className="app-shell">
      <header className="topbar">
        <div>
          <p className="eyebrow">Ajaia assessment build</p>
          <h1 className="brand-title">Threadline Docs</h1>
        </div>

        <div className="topbar-actions">
          <span className={`status-chip status-chip-${saveState}`}>
            {saveState === "saving" && "Saving"}
            {saveState === "saved" && "Saved"}
            {saveState === "error" && "Save error"}
            {saveState === "idle" && "Ready"}
          </span>

          <button
            type="button"
            className="secondary-button"
            onClick={() => fileInputRef.current?.click()}
            disabled={importLoading}
          >
            {importLoading ? "Importing..." : "Import .txt / .md"}
          </button>

          <button
            type="button"
            className="secondary-button"
            onClick={handleExportMarkdown}
            disabled={!activeDocument}
          >
            Export .md
          </button>

          <button
            type="button"
            className="secondary-button"
            onClick={handleExportPdf}
            disabled={!activeDocument}
          >
            Export PDF
          </button>

          <button
            type="button"
            className="primary-button"
            onClick={() => void handleCreateDocument()}
            disabled={createLoading}
          >
            {createLoading ? "Creating..." : "New document"}
          </button>

          <label className="user-switcher">
            <span>Working as</span>
            <select
              value={currentUserId}
              onChange={(event) => setCurrentUserId(event.target.value)}
            >
              {users.map((user) => (
                <option key={user.id} value={user.id}>
                  {user.name}
                </option>
              ))}
            </select>
          </label>
        </div>
      </header>

      <input
        ref={fileInputRef}
        type="file"
        accept=".txt,.md,text/plain,text/markdown"
        className="sr-only"
        onChange={(event) => {
          const file = event.target.files?.[0];
          if (file) {
            void handleImportFile(file);
          }
        }}
      />
      <input
        ref={attachmentInputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp,image/gif"
        className="sr-only"
        onChange={(event) => {
          const file = event.target.files?.[0];
          if (file) {
            void handleAttachmentFile(file);
          }
        }}
      />

      {notice ? (
        <div className={`notice notice-${notice.tone}`}>{notice.text}</div>
      ) : null}

      <div className="workspace-grid">
        <aside className="sidebar-card">
          <div className="sidebar-card-header">
            <div>
              <p className="section-kicker">Workspace</p>
              <h2>Documents</h2>
            </div>
            {currentUser ? (
              <div className="avatar-pill" title={currentUser.email}>
                <span>{initialsFor(currentUser.name)}</span>
              </div>
            ) : null}
          </div>

          <p className="sidebar-help">
            Owned and shared documents persist in a local JSON store, so the demo
            survives refreshes and user switching.
          </p>

          <DocumentSection
            title="Owned by me"
            emptyCopy="Create a draft or import a file to start a document."
            items={documents.owned}
            activeDocumentId={activeDocument?.id ?? null}
            onOpen={(documentId) => void openDocument(documentId)}
            loading={workspaceLoading}
          />

          <DocumentSection
            title="Shared with me"
            emptyCopy="Nothing has been shared with this user yet."
            items={documents.shared}
            activeDocumentId={activeDocument?.id ?? null}
            onOpen={(documentId) => void openDocument(documentId)}
            loading={workspaceLoading}
          />
        </aside>

        <main className="editor-column">
          {activeDocument ? (
            <>
              <section className="editor-meta-card">
                <div>
                  <p className="section-kicker">
                    {activeDocument.access === "owned" ? "Owned document" : "Shared draft"}
                  </p>
                  <input
                    className="document-title-input"
                    value={draftTitle}
                    onChange={(event) => setDraftTitle(event.target.value)}
                    placeholder="Untitled document"
                    disabled={!canEdit}
                  />
                  <div className="layout-switcher">
                    <button
                      type="button"
                      className={`layout-switcher-button ${layoutMode === "standard" ? "layout-switcher-button-active" : ""}`}
                      onClick={() => setLayoutMode("standard")}
                      disabled={!canEdit}
                    >
                      1 column
                    </button>
                    <button
                      type="button"
                      className={`layout-switcher-button ${layoutMode === "two-column" ? "layout-switcher-button-active" : ""}`}
                      onClick={() => setLayoutMode("two-column")}
                      disabled={!canEdit}
                    >
                      2 columns
                    </button>
                  </div>
                </div>

                <div className="document-meta-stack">
                  <span>{summaryBadge(activeDocument)}</span>
                  <span>Updated {formatTimestamp(activeDocument.updatedAt)}</span>
                  <span>{attachmentCountLabel(activeDocument.attachmentCount)}</span>
                  <span>{canEdit ? "Editor access" : "Viewer access"}</span>
                  <span>{layoutMode === "two-column" ? "Two-column layout" : "Standard layout"}</span>
                  {activeDocument.sourceFileName ? (
                    <span>Imported from {activeDocument.sourceFileName}</span>
                  ) : (
                    <span>Native draft</span>
                  )}
                  <span>
                    Active now:{" "}
                    {activeUsers.length > 0
                      ? activeUsers.map((user) => `${user.userName} (${formatPresenceLabel(user.activity)})`).join(", ")
                      : "No one else in the doc"}
                  </span>
                </div>
              </section>

              <RichTextEditor
                ref={editorRef}
                key={activeDocument.id}
                title={draftTitle}
                value={draftContent}
                layoutMode={layoutMode}
                editable={canEdit}
                loading={documentLoading}
                onChange={setDraftContent}
                onLayoutChange={setLayoutMode}
                onOpenAttachmentPicker={() => attachmentInputRef.current?.click()}
              />

              <AttachmentSection
                sectionTitle={attachmentSectionTitle}
                onSectionTitleChange={setAttachmentSectionTitle}
                attachments={activeDocument.attachments}
                loading={attachmentLoading}
                actionLoadingId={attachmentActionLoadingId}
                canEdit={canEdit}
                canUpload={!documentLoading && canEdit}
                onUpload={() => attachmentInputRef.current?.click()}
                onRename={(attachmentId, label) => void handleRenameAttachment(attachmentId, label)}
                onDelete={(attachmentId) => void handleDeleteAttachment(attachmentId)}
                onCite={handleCiteAttachment}
              />

              <section className="feature-grid">
                <CommentsPanel
                  comments={activeDocument.comments}
                  canEdit={canEdit}
                  commentDraft={commentDraft}
                  commentSelection={commentSelection}
                  loading={commentLoading}
                  actionLoadingId={commentActionLoadingId}
                  onCaptureSelection={handleCaptureCommentSelection}
                  onDraftChange={setCommentDraft}
                  onCancel={() => {
                    setCommentDraft("");
                    setCommentSelection("");
                  }}
                  onSubmit={() => void handleAddComment()}
                  onStatusChange={(commentId, status) =>
                    void handleUpdateCommentStatus(commentId, status)
                  }
                />

                <VersionHistoryPanel
                  versions={activeDocument.versions}
                  canEdit={canEdit}
                  actionLoadingId={versionActionLoadingId}
                  onRestore={(versionId) => void handleRestoreVersion(versionId)}
                />
              </section>
            </>
          ) : (
            <section className="empty-state-card">
              <p className="section-kicker">No active document</p>
              <h2>Open a document or create a new one</h2>
              <p>
                Use the left sidebar to open an existing draft, or start a fresh
                document from the top bar.
              </p>
            </section>
          )}
        </main>

        <aside className="share-card">
          <div className="share-card-header">
            <div>
              <p className="section-kicker">Sharing</p>
              <h2>Access</h2>
            </div>
          </div>

          {activeDocument ? (
            <>
              <dl className="detail-list">
                <div>
                  <dt>Owner</dt>
                  <dd>{activeDocument.ownerName}</dd>
                </div>
                <div>
                  <dt>Access mode</dt>
                  <dd>
                    {activeDocument.access === "owned"
                      ? "You own this document"
                      : activeDocument.canEdit
                        ? "You can edit this shared draft"
                        : "You can view this shared draft"}
                  </dd>
                </div>
              </dl>

              <div className="share-list">
                <h3>Active now</h3>
                {activeUsers.length > 0 ? (
                  <ul>
                    {activeUsers.map((user) => (
                      <li key={user.userId} className="share-person-row">
                        <div className="avatar-pill muted-avatar">
                          <span>{initialsFor(user.userName)}</span>
                        </div>
                        <div>
                          <p>{user.userName}</p>
                          <p className="share-email">{formatPresenceLabel(user.activity)}</p>
                        </div>
                        <span className="share-role">{formatTimestamp(user.lastSeen)}</span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="sidebar-help">No live viewers right now.</p>
                )}
              </div>

              {activeDocument.canManageAccess ? (
                <div className="share-form">
                  <label className="form-label" htmlFor="share-email">
                    Grant access by email
                  </label>
                  <input
                    id="share-email"
                    list="share-candidates"
                    type="email"
                    className="text-input"
                    placeholder="bob@ajaia.local"
                    value={shareEmail}
                    onChange={(event) => setShareEmail(event.target.value)}
                  />
                  <label className="form-label" htmlFor="share-permission">
                    Permission
                  </label>
                  <select
                    id="share-permission"
                    className="text-input"
                    value={sharePermission}
                    onChange={(event) => setSharePermission(event.target.value as SharePermission)}
                  >
                    <option value="editor">Editor</option>
                    <option value="viewer">Viewer</option>
                  </select>
                  <datalist id="share-candidates">
                    {shareCandidates.map((email) => (
                      <option key={email} value={email} />
                    ))}
                  </datalist>
                  <button
                    type="button"
                    className="primary-button wide-button"
                    disabled={!shareEmail.trim() || shareLoading}
                    onClick={() => void handleShare()}
                  >
                    {shareLoading ? "Sharing..." : "Share document"}
                  </button>
                  <p className="field-help">
                    Demo users available: {shareCandidates.join(", ") || "none left to share"}
                  </p>
                </div>
              ) : (
                <p className="sidebar-help">
                  Only the owner can grant access. Switch users from the top bar
                  to demonstrate the shared experience.
                </p>
              )}

              <div className="share-list">
                <h3>People with access</h3>
                {activeDocument.shares.length > 0 ? (
                  <ul>
                    {activeDocument.shares.map((share) => (
                      <li key={share.id} className="share-person-row">
                        <div className="avatar-pill muted-avatar">
                          <span>{initialsFor(share.userName)}</span>
                        </div>
                        <div>
                          <p>{share.userName}</p>
                          <p className="share-email">{share.userEmail}</p>
                        </div>
                        {activeDocument.canManageAccess ? (
                          <select
                            className="share-role-select"
                            value={share.permission}
                            disabled={sharePermissionLoadingId === share.id}
                            onChange={(event) =>
                              void handleUpdateSharePermission(
                                share.id,
                                event.target.value as SharePermission,
                              )
                            }
                          >
                            <option value="editor">editor</option>
                            <option value="viewer">viewer</option>
                          </select>
                        ) : (
                          <span className="share-role">{share.permission}</span>
                        )}
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="sidebar-help">No collaborators yet.</p>
                )}
              </div>
            </>
          ) : (
            <p className="sidebar-help">
              Sharing controls appear once a document is selected.
            </p>
          )}
        </aside>
      </div>
    </div>
  );
}

function DocumentSection({
  title,
  emptyCopy,
  items,
  activeDocumentId,
  onOpen,
  loading,
}: {
  title: string;
  emptyCopy: string;
  items: DocumentSummary[];
  activeDocumentId: string | null;
  onOpen: (documentId: string) => void;
  loading: boolean;
}) {
  return (
    <section className="document-section">
      <div className="document-section-heading">
        <h3>{title}</h3>
        <span>{items.length}</span>
      </div>

      {loading ? (
        <p className="sidebar-help">Loading documents...</p>
      ) : items.length === 0 ? (
        <p className="sidebar-help">{emptyCopy}</p>
      ) : (
        <ul className="document-list">
          {items.map((summary) => {
            const active = summary.id === activeDocumentId;

            return (
              <li key={summary.id}>
                <button
                  type="button"
                  className={`document-row ${active ? "document-row-active" : ""}`}
                  onClick={() => onOpen(summary.id)}
                >
                  <div className="document-row-title-line">
                    <strong>{summary.title}</strong>
                    <span className="document-badge">
                      {summary.access === "owned" ? "Owned" : "Shared"}
                    </span>
                  </div>
                  <p>{summary.snippet}</p>
                  <div className="document-row-footer">
                    <span>
                      {summaryBadge(summary)}
                      {summary.attachmentCount > 0
                        ? ` · ${attachmentCountLabel(summary.attachmentCount)}`
                        : ""}
                    </span>
                    <span>{formatTimestamp(summary.updatedAt)}</span>
                  </div>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

function AttachmentSection({
  sectionTitle,
  onSectionTitleChange,
  attachments,
  loading,
  actionLoadingId,
  canEdit,
  canUpload,
  onUpload,
  onRename,
  onDelete,
  onCite,
}: {
  sectionTitle: string;
  onSectionTitleChange: (nextValue: string) => void;
  attachments: AttachmentRecord[];
  loading: boolean;
  actionLoadingId: string | null;
  canEdit: boolean;
  canUpload: boolean;
  onUpload: () => void;
  onRename: (attachmentId: string, label: string) => void;
  onDelete: (attachmentId: string) => void;
  onCite: (attachment: AttachmentRecord) => void;
}) {
  const [editingSectionTitle, setEditingSectionTitle] = useState(false);
  const [sectionTitleDraft, setSectionTitleDraft] = useState(sectionTitle);
  const [editingAttachmentId, setEditingAttachmentId] = useState<string | null>(null);
  const [draftLabels, setDraftLabels] = useState<Record<string, string>>({});

  useEffect(() => {
    setSectionTitleDraft(sectionTitle);
  }, [sectionTitle]);

  function beginAttachmentRename(attachment: AttachmentRecord) {
    const currentLabel = attachmentDisplayName(attachment);
    setDraftLabels((current) => ({
      ...current,
      [attachment.id]: current[attachment.id] ?? currentLabel,
    }));
    setEditingAttachmentId(attachment.id);
  }

  function cancelAttachmentRename(attachment: AttachmentRecord) {
    const currentLabel = attachmentDisplayName(attachment);
    setDraftLabels((current) => ({
      ...current,
      [attachment.id]: currentLabel,
    }));
    setEditingAttachmentId(null);
  }

  function saveSectionTitle() {
    onSectionTitleChange(sectionTitleDraft);
    setEditingSectionTitle(false);
  }

  function cancelSectionTitleRename() {
    setSectionTitleDraft(sectionTitle);
    setEditingSectionTitle(false);
  }

  return (
    <section className="attachment-card">
      <div className="attachment-card-header">
        <div>
          <p className="section-kicker">Attachments</p>
          {editingSectionTitle ? (
            <div className="attachment-inline-edit">
              <input
                className="attachment-section-title-input"
                value={sectionTitleDraft}
                onChange={(event) => setSectionTitleDraft(event.target.value)}
                placeholder="Attachment section title"
              />
              <div className="attachment-actions">
                <button
                  type="button"
                  className="attachment-action-button"
                  onClick={saveSectionTitle}
                >
                  Save
                </button>
                <button
                  type="button"
                  className="attachment-action-button"
                  onClick={cancelSectionTitleRename}
                >
                  Cancel
                </button>
              </div>
            </div>
          ) : (
            <div className="attachment-heading-row">
              <h2 className="attachment-section-title">{sectionTitle}</h2>
              {canEdit ? (
                <button
                  type="button"
                  className="attachment-action-button"
                  onClick={() => setEditingSectionTitle(true)}
                >
                  Rename section
                </button>
              ) : null}
            </div>
          )}
        </div>

        <button
          type="button"
          className="secondary-button"
          disabled={!canUpload || loading}
          onClick={onUpload}
        >
          {loading ? "Uploading..." : "Attach photo"}
        </button>
      </div>

      <p className="sidebar-help">
        PNG, JPG, GIF, and WEBP images up to 1.5 MB.
      </p>
      <p className="attachment-note">
        <code>Cite</code> uses the photo name shown on each attachment row. Use{" "}
        <code>Rename photo</code> below to change what gets inserted into the
        document.
      </p>

      {attachments.length === 0 ? (
        <p className="sidebar-help">No attachments yet.</p>
      ) : (
        <div className="attachment-list">
          {attachments.map((attachment) => {
            const photoName = attachmentDisplayName(attachment);

            return (
              <article key={attachment.id} className="attachment-row">
                <img
                  className="attachment-preview"
                  src={attachment.dataUrl}
                  alt={photoName}
                />
                <div className="attachment-meta">
                  {editingAttachmentId === attachment.id ? (
                    <div className="attachment-inline-edit">
                      <input
                        className="attachment-label-input"
                        value={draftLabels[attachment.id] ?? photoName}
                        onChange={(event) =>
                          setDraftLabels((current) => ({
                            ...current,
                            [attachment.id]: event.target.value,
                          }))
                        }
                      />
                      <div className="attachment-actions">
                        <button
                          type="button"
                          className="attachment-action-button"
                          disabled={actionLoadingId === attachment.id}
                          onClick={() => {
                            onRename(
                              attachment.id,
                              draftLabels[attachment.id] ?? photoName,
                            );
                            setEditingAttachmentId(null);
                          }}
                        >
                          Save
                        </button>
                        <button
                          type="button"
                          className="attachment-action-button"
                          disabled={actionLoadingId === attachment.id}
                          onClick={() => cancelAttachmentRename(attachment)}
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  ) : (
                    <>
                      <strong className="attachment-label">{photoName}</strong>
                      <p>
                        {attachment.fileName === photoName
                          ? formatFileSize(attachment.sizeBytes)
                          : `${attachment.fileName} · ${formatFileSize(attachment.sizeBytes)}`}
                      </p>
                      <span>
                        {attachment.uploadedByName} · {formatTimestamp(attachment.uploadedAt)}
                      </span>
                      <div className="attachment-actions">
                        <button
                          type="button"
                          className="attachment-action-button"
                          disabled={!canEdit}
                          onClick={() => onCite(attachment)}
                        >
                          Cite
                        </button>
                        {canEdit ? (
                          <>
                            <button
                              type="button"
                              className="attachment-action-button"
                              disabled={actionLoadingId === attachment.id}
                              onClick={() => beginAttachmentRename(attachment)}
                            >
                              Rename photo
                            </button>
                            <button
                              type="button"
                              className="attachment-action-button attachment-action-danger"
                              disabled={actionLoadingId === attachment.id}
                              onClick={() => onDelete(attachment.id)}
                            >
                              Delete
                            </button>
                          </>
                        ) : null}
                      </div>
                    </>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}

function CommentsPanel({
  comments,
  canEdit,
  commentDraft,
  commentSelection,
  loading,
  actionLoadingId,
  onCaptureSelection,
  onDraftChange,
  onCancel,
  onSubmit,
  onStatusChange,
}: {
  comments: CommentRecord[];
  canEdit: boolean;
  commentDraft: string;
  commentSelection: string;
  loading: boolean;
  actionLoadingId: string | null;
  onCaptureSelection: () => void;
  onDraftChange: (nextValue: string) => void;
  onCancel: () => void;
  onSubmit: () => void;
  onStatusChange: (commentId: string, status: "open" | "resolved") => void;
}) {
  return (
    <section className="feature-card">
      <div className="feature-card-header">
        <div>
          <p className="section-kicker">Comments</p>
          <h3>Discussion</h3>
        </div>
        {canEdit ? (
          <button type="button" className="secondary-button" onClick={onCaptureSelection}>
            Comment on selection
          </button>
        ) : null}
      </div>

      {commentSelection ? (
        <div className="comment-composer">
          <p className="comment-selection-quote">“{commentSelection}”</p>
          <textarea
            className="text-input comment-textarea"
            value={commentDraft}
            onChange={(event) => onDraftChange(event.target.value)}
            placeholder="Leave context, a question, or a suggested change."
          />
          <div className="attachment-actions">
            <button
              type="button"
              className="primary-button"
              disabled={!commentDraft.trim() || loading}
              onClick={onSubmit}
            >
              {loading ? "Saving..." : "Add comment"}
            </button>
            <button type="button" className="secondary-button" onClick={onCancel}>
              Cancel
            </button>
          </div>
        </div>
      ) : null}

      {comments.length === 0 ? (
        <p className="sidebar-help">No comments yet.</p>
      ) : (
        <div className="comment-list">
          {comments.map((comment) => (
            <article key={comment.id} className="comment-item">
              <div className="comment-item-header">
                <strong>{comment.authorName}</strong>
                <span className={`comment-status comment-status-${comment.status}`}>
                  {comment.status}
                </span>
              </div>
              <p className="comment-selection-quote">“{comment.selectedText}”</p>
              <p>{comment.body}</p>
              <div className="comment-item-footer">
                <span>{formatTimestamp(comment.createdAt)}</span>
                {canEdit ? (
                  <button
                    type="button"
                    className="attachment-action-button"
                    disabled={actionLoadingId === comment.id}
                    onClick={() =>
                      onStatusChange(
                        comment.id,
                        comment.status === "open" ? "resolved" : "open",
                      )
                    }
                  >
                    {comment.status === "open" ? "Resolve" : "Reopen"}
                  </button>
                ) : null}
              </div>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}

function VersionHistoryPanel({
  versions,
  canEdit,
  actionLoadingId,
  onRestore,
}: {
  versions: VersionRecord[];
  canEdit: boolean;
  actionLoadingId: string | null;
  onRestore: (versionId: string) => void;
}) {
  return (
    <section className="feature-card">
      <div className="feature-card-header">
        <div>
          <p className="section-kicker">Version history</p>
          <h3>Saved states</h3>
        </div>
      </div>

      {versions.length === 0 ? (
        <p className="sidebar-help">Versions appear as the document evolves.</p>
      ) : (
        <div className="version-list">
          {versions.map((version) => (
            <article key={version.id} className="version-item">
              <div className="version-item-header">
                <strong>{version.reason}</strong>
                {canEdit ? (
                  <button
                    type="button"
                    className="attachment-action-button"
                    disabled={actionLoadingId === version.id}
                    onClick={() => onRestore(version.id)}
                  >
                    Restore
                  </button>
                ) : null}
              </div>
              <p>{version.summary}</p>
              <div className="comment-item-footer">
                <span>{version.createdByName}</span>
                <span>{formatTimestamp(version.createdAt)}</span>
              </div>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}

function hasDocument(groups: DocumentGroups, documentId: string) {
  return [...groups.owned, ...groups.shared].some((document) => document.id === documentId);
}

function syncSummaryList(items: DocumentSummary[], document: DocumentDetail) {
  const foundIndex = items.findIndex((item) => item.id === document.id);

  if (foundIndex === -1) {
    return items;
  }

  const next = [...items];
  next[foundIndex] = {
    id: document.id,
    title: document.title,
    ownerId: document.ownerId,
    ownerName: document.ownerName,
    access: document.access,
    createdAt: document.createdAt,
    updatedAt: document.updatedAt,
    snippet: document.snippet,
    sourceFileName: document.sourceFileName,
    attachmentCount: document.attachmentCount,
    layoutMode: document.layoutMode,
  };

  next.sort((left, right) => right.updatedAt.localeCompare(left.updatedAt));
  return next;
}

export default App;
