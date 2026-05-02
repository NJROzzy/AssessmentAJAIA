import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { tmpdir } from "node:os";
import { createStore } from "../server/store.mjs";

test("documents persist and shared access is visible across store reloads", async (context) => {
  const tempDir = await mkdtemp(path.join(tmpdir(), "ajaia-docs-"));
  const dataFile = path.join(tempDir, "app-state.json");

  context.after(async () => {
    await rm(tempDir, { recursive: true, force: true });
  });

  const store = createStore({ dataFile });

  const createdDocument = await store.createDocument("user-alice", {
    title: "Shared rollout draft",
    contentHtml: "<h1>Launch</h1><p>Coordinate the checklist.</p>",
    layoutMode: "standard",
    attachmentSectionTitle: "Launch visuals",
  });

  assert.equal(createdDocument.title, "Shared rollout draft");
  assert.equal(createdDocument.attachmentSectionTitle, "Launch visuals");

  const updatedDocument = await store.updateDocument("user-alice", createdDocument.id, {
    title: "Shared rollout draft",
    contentHtml:
      "<h1>Launch</h1><p>Coordinate the checklist.</p><ul><li>QA</li><li>Support</li></ul><p>[Photo: launch-mock.png]</p>",
    layoutMode: "two-column",
    attachmentSectionTitle: "Launch visuals",
  });

  assert.match(updatedDocument.contentHtml, /<ul>/);
  assert.equal(updatedDocument.layoutMode, "two-column");

  const sharedDocument = await store.shareDocument(
    "user-alice",
    createdDocument.id,
    "bob@ajaia.local",
  );

  assert.equal(sharedDocument.shares.some((share) => share.userEmail === "bob@ajaia.local"), true);

  const attachmentDataUrl =
    "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9WnK8K0AAAAASUVORK5CYII=";

  const withAttachment = await store.addAttachment("user-bob", createdDocument.id, {
    fileName: "launch-mock.png",
    mimeType: "image/png",
    dataUrl: attachmentDataUrl,
    sizeBytes: 68,
  });

  assert.equal(withAttachment.attachments.length, 1);
  assert.equal(withAttachment.attachments[0].uploadedByName, "Bob Singh");
  assert.equal(withAttachment.attachments[0].label, "launch-mock.png");

  const renamedAttachment = await store.renameAttachment(
    "user-alice",
    createdDocument.id,
    withAttachment.attachments[0].id,
    "Final launch visual",
  );

  assert.equal(renamedAttachment.attachments[0].label, "Final launch visual");
  assert.equal(renamedAttachment.attachments[0].fileName, "Final launch visual");
  assert.match(renamedAttachment.contentHtml, /\[Photo: Final launch visual\]/);
  assert.doesNotMatch(renamedAttachment.contentHtml, /\[Photo: launch-mock\.png\]/);

  const freshStore = createStore({ dataFile });
  const bobDocuments = await freshStore.listDocumentsForUser("user-bob");
  assert.equal(
    bobDocuments.shared.some((document) => document.id === createdDocument.id),
    true,
  );

  const bobView = await freshStore.getDocumentForUser("user-bob", createdDocument.id);
  assert.equal(bobView.access, "shared");
  assert.equal(bobView.ownerName, "Alice Kim");
  assert.match(bobView.contentHtml, /Support/);
  assert.equal(bobView.attachmentSectionTitle, "Launch visuals");
  assert.equal(bobView.layoutMode, "two-column");
  assert.equal(bobView.attachments.length, 1);
  assert.equal(bobView.attachments[0].label, "Final launch visual");
  assert.equal(bobView.attachments[0].fileName, "Final launch visual");
  assert.match(bobView.contentHtml, /\[Photo: Final launch visual\]/);

  const deletedAttachment = await freshStore.deleteAttachment(
    "user-bob",
    createdDocument.id,
    bobView.attachments[0].id,
  );

  assert.equal(deletedAttachment.attachments.length, 0);
});

test("older attachments without labels still expose a usable citation name", async (context) => {
  const tempDir = await mkdtemp(path.join(tmpdir(), "ajaia-docs-"));
  const dataFile = path.join(tempDir, "app-state.json");

  context.after(async () => {
    await rm(tempDir, { recursive: true, force: true });
  });

  const store = createStore({ dataFile });

  const createdDocument = await store.createDocument("user-casey", {
    title: "Attachment fallback",
    contentHtml: "<p>Photo citations should stay stable.</p>",
    layoutMode: "standard",
    attachmentSectionTitle: "Photos",
  });

  const attachmentDataUrl =
    "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9WnK8K0AAAAASUVORK5CYII=";

  const withAttachment = await store.addAttachment("user-casey", createdDocument.id, {
    fileName: "team-shot.png",
    mimeType: "image/png",
    dataUrl: attachmentDataUrl,
    sizeBytes: 68,
  });

  const raw = JSON.parse(await readFile(dataFile, "utf8"));
  raw.attachments[0] = {
    ...raw.attachments[0],
    label: undefined,
  };
  await writeFile(dataFile, `${JSON.stringify(raw, null, 2)}\n`, "utf8");

  const freshStore = createStore({ dataFile });
  const reopened = await freshStore.getDocumentForUser("user-casey", createdDocument.id);

  assert.equal(withAttachment.attachments[0].label, "team-shot.png");
  assert.equal(reopened.attachments[0].label, "team-shot.png");
});

test("older renamed attachments promote the renamed value to the real file name", async (context) => {
  const tempDir = await mkdtemp(path.join(tmpdir(), "ajaia-docs-"));
  const dataFile = path.join(tempDir, "app-state.json");

  context.after(async () => {
    await rm(tempDir, { recursive: true, force: true });
  });

  const store = createStore({ dataFile });

  const createdDocument = await store.createDocument("user-casey", {
    title: "Attachment name migration",
    contentHtml: "<p>[Photo: profile(1).jpg]</p>",
    layoutMode: "standard",
    attachmentSectionTitle: "Photos",
  });

  const attachmentDataUrl =
    "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9WnK8K0AAAAASUVORK5CYII=";

  await store.addAttachment("user-casey", createdDocument.id, {
    fileName: "profile(1).jpg",
    mimeType: "image/png",
    dataUrl: attachmentDataUrl,
    sizeBytes: 68,
  });

  const raw = JSON.parse(await readFile(dataFile, "utf8"));
  raw.attachments[0] = {
    ...raw.attachments[0],
    label: "NJR.jpg",
    fileName: "profile(1).jpg",
  };
  await writeFile(dataFile, `${JSON.stringify(raw, null, 2)}\n`, "utf8");

  const freshStore = createStore({ dataFile });
  const reopened = await freshStore.getDocumentForUser("user-casey", createdDocument.id);

  assert.equal(reopened.attachments[0].label, "NJR.jpg");
  assert.equal(reopened.attachments[0].fileName, "NJR.jpg");
});

test("viewer and editor permissions gate editing while comments and versions stay restorable", async (context) => {
  const tempDir = await mkdtemp(path.join(tmpdir(), "ajaia-docs-"));
  const dataFile = path.join(tempDir, "app-state.json");

  context.after(async () => {
    await rm(tempDir, { recursive: true, force: true });
  });

  const store = createStore({ dataFile });

  const createdDocument = await store.createDocument("user-alice", {
    title: "Roadmap notes",
    contentHtml: "<p>Initial draft</p>",
    layoutMode: "standard",
    attachmentSectionTitle: "Roadmap visuals",
  });

  const viewerShared = await store.shareDocument(
    "user-alice",
    createdDocument.id,
    "bob@ajaia.local",
    "viewer",
  );

  assert.equal(viewerShared.shares[0].permission, "viewer");

  await assert.rejects(
    () =>
      store.updateDocument("user-bob", createdDocument.id, {
        title: "Roadmap notes",
        contentHtml: "<p>Viewer should not edit</p>",
        layoutMode: "standard",
        attachmentSectionTitle: "Roadmap visuals",
      }),
    /view-only access/i,
  );

  const editorShared = await store.updateSharePermission(
    "user-alice",
    createdDocument.id,
    viewerShared.shares[0].id,
    "editor",
  );

  assert.equal(editorShared.shares[0].permission, "editor");
  assert.equal(editorShared.canManageAccess, true);

  const bobEditableView = await store.getDocumentForUser("user-bob", createdDocument.id);
  assert.equal(bobEditableView.canEdit, true);
  assert.equal(bobEditableView.canManageAccess, false);

  const updatedDocument = await store.updateDocument("user-bob", createdDocument.id, {
    title: "Roadmap notes revised",
    contentHtml: "<p>Updated draft</p>",
    layoutMode: "two-column",
    attachmentSectionTitle: "Roadmap visuals",
  });

  assert.equal(updatedDocument.versions.length >= 2, true);

  const commentedDocument = await store.addComment("user-bob", createdDocument.id, {
    body: "Clarify this milestone.",
    selectedText: "Updated draft",
  });

  assert.equal(commentedDocument.comments.length, 1);
  assert.equal(commentedDocument.comments[0].status, "open");

  const resolvedDocument = await store.updateCommentStatus(
    "user-alice",
    createdDocument.id,
    commentedDocument.comments[0].id,
    "resolved",
  );

  assert.equal(resolvedDocument.comments[0].status, "resolved");

  const oldestVersion = resolvedDocument.versions[resolvedDocument.versions.length - 1];
  const restoredDocument = await store.restoreVersion(
    "user-bob",
    createdDocument.id,
    oldestVersion.id,
  );

  assert.equal(restoredDocument.title, "Roadmap notes");
  assert.match(restoredDocument.contentHtml, /Initial draft/);
});
