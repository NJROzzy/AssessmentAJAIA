import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createStore, StoreError } from "./store.mjs";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const projectRoot = path.resolve(__dirname, "..");
const distDirectory = path.join(projectRoot, "dist");
const defaultDataFile = path.join(projectRoot, "server", "data", "app-state.json");

function json(response, statusCode, payload) {
  response.writeHead(statusCode, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
  });
  response.end(`${JSON.stringify(payload)}\n`);
}

function text(response, statusCode, payload) {
  response.writeHead(statusCode, {
    "Content-Type": "text/plain; charset=utf-8",
    "Cache-Control": "no-store",
  });
  response.end(payload);
}

async function readJsonBody(request) {
  const chunks = [];
  let size = 0;

  for await (const chunk of request) {
    size += chunk.length;

    if (size > 4_000_000) {
      throw new StoreError("Request body is too large.", 413);
    }

    chunks.push(chunk);
  }

  if (chunks.length === 0) {
    return {};
  }

  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw new StoreError("Request body must be valid JSON.", 400);
  }
}

function demoUserIdFrom(request) {
  return request.headers["x-demo-user-id"];
}

function assertString(value, fallbackMessage) {
  if (typeof value !== "string") {
    throw new StoreError(fallbackMessage, 400);
  }

  return value;
}

function assertNumber(value, fallbackMessage) {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw new StoreError(fallbackMessage, 400);
  }

  return value;
}

function optionalLayoutMode(value) {
  return value === "two-column" ? "two-column" : "standard";
}

async function serveStaticAsset(pathname, response) {
  let relativePath = pathname === "/" ? "index.html" : pathname.slice(1);
  relativePath = relativePath.replaceAll("\\", "/");
  const assetPath = path.resolve(distDirectory, relativePath);

  if (!assetPath.startsWith(distDirectory)) {
    json(response, 403, { error: "Invalid file path." });
    return true;
  }

  try {
    const fileContents = await readFile(assetPath);
    const extension = path.extname(assetPath).toLowerCase();
    const contentType =
      extension === ".js"
        ? "text/javascript; charset=utf-8"
        : extension === ".css"
          ? "text/css; charset=utf-8"
          : extension === ".svg"
            ? "image/svg+xml"
            : extension === ".html"
              ? "text/html; charset=utf-8"
              : extension === ".json"
                ? "application/json; charset=utf-8"
                : "application/octet-stream";

    response.writeHead(200, {
      "Content-Type": contentType,
    });
    response.end(fileContents);
    return true;
  } catch (error) {
    if (error?.code !== "ENOENT") {
      throw error;
    }
  }

  try {
    const indexContents = await readFile(path.join(distDirectory, "index.html"));
    response.writeHead(200, {
      "Content-Type": "text/html; charset=utf-8",
    });
    response.end(indexContents);
    return true;
  } catch (error) {
    if (error?.code === "ENOENT") {
      text(
        response,
        404,
        "The client build was not found. Run `npm run build` or use `npm run dev`.",
      );
      return true;
    }

    throw error;
  }
}

export function createApp({ dataFile = defaultDataFile } = {}) {
  const store = createStore({ dataFile });

  const server = createServer(async (request, response) => {
    try {
      if (!request.url || !request.method) {
        json(response, 400, { error: "Malformed request." });
        return;
      }

      const url = new URL(request.url, "http://localhost");
      const parts = url.pathname.split("/").filter(Boolean);

      if (request.method === "GET" && url.pathname === "/api/health") {
        json(response, 200, { ok: true });
        return;
      }

      if (request.method === "GET" && url.pathname === "/api/users") {
        json(response, 200, await store.getUsers());
        return;
      }

      if (parts[0] === "api") {
        const userId = demoUserIdFrom(request);

        if (typeof userId !== "string" || !userId) {
          throw new StoreError("Select a demo user before using the editor.", 401);
        }

        if (request.method === "GET" && parts.length === 2 && parts[1] === "documents") {
          json(response, 200, await store.listDocumentsForUser(userId));
          return;
        }

        if (request.method === "POST" && parts.length === 2 && parts[1] === "documents") {
          const body = await readJsonBody(request);
          json(
            response,
            201,
            await store.createDocument(userId, {
              title: assertString(body.title, "A document title is required."),
              contentHtml: assertString(
                body.contentHtml,
                "Document content must be provided as HTML.",
              ),
              layoutMode: optionalLayoutMode(body.layoutMode),
              attachmentSectionTitle:
                typeof body.attachmentSectionTitle === "string"
                  ? body.attachmentSectionTitle
                  : undefined,
              sourceFileName:
                typeof body.sourceFileName === "string" ? body.sourceFileName : undefined,
            }),
          );
          return;
        }

        if (parts.length === 3 && parts[1] === "documents" && request.method === "GET") {
          json(response, 200, await store.getDocumentForUser(userId, parts[2]));
          return;
        }

        if (parts.length === 3 && parts[1] === "documents" && request.method === "PATCH") {
          const body = await readJsonBody(request);
          json(
            response,
            200,
            await store.updateDocument(userId, parts[2], {
              title: assertString(body.title, "A document title is required."),
              contentHtml: assertString(
                body.contentHtml,
                "Document content must be provided as HTML.",
              ),
              layoutMode: optionalLayoutMode(body.layoutMode),
              attachmentSectionTitle:
                typeof body.attachmentSectionTitle === "string"
                  ? body.attachmentSectionTitle
                  : undefined,
            }),
          );
          return;
        }

        if (
          parts.length === 4 &&
          parts[1] === "documents" &&
          parts[3] === "attachments" &&
          request.method === "POST"
        ) {
          const body = await readJsonBody(request);
          json(
            response,
            201,
            await store.addAttachment(userId, parts[2], {
              fileName: assertString(body.fileName, "An attachment file name is required."),
              mimeType: assertString(body.mimeType, "An attachment mime type is required."),
              dataUrl: assertString(body.dataUrl, "Attachment image data is required."),
              sizeBytes: assertNumber(body.sizeBytes, "Attachment size must be a number."),
            }),
          );
          return;
        }

        if (
          parts.length === 5 &&
          parts[1] === "documents" &&
          parts[3] === "attachments" &&
          request.method === "PATCH"
        ) {
          const body = await readJsonBody(request);
          json(
            response,
            200,
            await store.renameAttachment(
              userId,
              parts[2],
              parts[4],
              assertString(body.label, "An attachment label is required."),
            ),
          );
          return;
        }

        if (
          parts.length === 5 &&
          parts[1] === "documents" &&
          parts[3] === "attachments" &&
          request.method === "DELETE"
        ) {
          json(
            response,
            200,
            await store.deleteAttachment(userId, parts[2], parts[4]),
          );
          return;
        }

        if (
          parts.length === 4 &&
          parts[1] === "documents" &&
          parts[3] === "share" &&
          request.method === "POST"
        ) {
          const body = await readJsonBody(request);
          json(
            response,
            201,
            await store.shareDocument(
              userId,
              parts[2],
              assertString(body.email, "A collaborator email is required."),
            ),
          );
          return;
        }

        json(response, 404, { error: "API route not found." });
        return;
      }

      await serveStaticAsset(url.pathname, response);
    } catch (error) {
      const status = error instanceof StoreError ? error.status : 500;
      const message =
        error instanceof Error ? error.message : "Unexpected server error.";
      json(response, status, { error: message });
    }
  });

  return { server };
}
