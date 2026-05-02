const ALLOWED_TAGS = new Set([
  "a",
  "b",
  "blockquote",
  "br",
  "code",
  "em",
  "h1",
  "h2",
  "h3",
  "i",
  "li",
  "ol",
  "p",
  "pre",
  "strong",
  "u",
  "ul",
]);

const ALLOWED_STYLES = new Set([
  "color",
  "font-size",
  "text-align",
]);

function escapeAttribute(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll('"', "&quot;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}

function extractAttribute(source, attributeName) {
  const match = new RegExp(
    `${attributeName}\\s*=\\s*("([^"]*)"|'([^']*)'|([^\\s>]+))`,
    "i",
  ).exec(source);

  return match?.[2] ?? match?.[3] ?? match?.[4] ?? "";
}

function sanitizeStyle(rawStyle) {
  return rawStyle
    .split(";")
    .map((part) => part.trim())
    .filter(Boolean)
    .map((declaration) => {
      const [property, ...valueParts] = declaration.split(":");
      const styleName = property?.trim().toLowerCase() ?? "";
      const styleValue = valueParts.join(":").trim();

      if (!ALLOWED_STYLES.has(styleName) || !styleValue) {
        return null;
      }

      if (/expression|url\(|javascript:/i.test(styleValue)) {
        return null;
      }

      return `${styleName}: ${styleValue}`;
    })
    .filter(Boolean)
    .join("; ");
}

function sanitizeHref(href) {
  const trimmed = href.trim();

  if (/^(https?:\/\/|mailto:|#)/i.test(trimmed)) {
    return trimmed;
  }

  return "#";
}

export function sanitizeHtml(html = "") {
  const source = String(html);
  let sanitized = source
    .replace(/<\s*(script|style|iframe|object|embed|link|meta)[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi, "")
    .replace(/<\s*(script|style|iframe|object|embed|link|meta)[^>]*\/?>/gi, "");

  sanitized = sanitized.replace(/<([a-z0-9]+)([^>]*)>/gi, (match, rawTag, rawAttrs) => {
    const tag = rawTag.toLowerCase();

    if (!ALLOWED_TAGS.has(tag)) {
      return "";
    }

    if (tag === "br") {
      return "<br />";
    }

    const attrs = [];
    const style = extractAttribute(rawAttrs, "style");
    const href = extractAttribute(rawAttrs, "href");

    if (style) {
      const safeStyle = sanitizeStyle(style);
      if (safeStyle) {
        attrs.push(`style="${escapeAttribute(safeStyle)}"`);
      }
    }

    if (tag === "a") {
      attrs.push(`href="${escapeAttribute(sanitizeHref(href))}"`);
      attrs.push('target="_blank"');
      attrs.push('rel="noopener noreferrer"');
    }

    const attrString = attrs.length > 0 ? ` ${attrs.join(" ")}` : "";
    return `<${tag}${attrString}>`;
  });

  sanitized = sanitized.replace(/<\/([a-z0-9]+)[^>]*>/gi, (match, rawTag) => {
    const tag = rawTag.toLowerCase();
    return ALLOWED_TAGS.has(tag) ? `</${tag}>` : "";
  });

  return sanitized.trim() || "<p></p>";
}
