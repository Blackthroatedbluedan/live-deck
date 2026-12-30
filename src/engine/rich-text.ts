import type { RichText } from "../schema/deck.js";

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/** Parse [label](url) in plain strings. */
function linkifyMarkdown(s: string): string {
  return escapeHtml(s).replace(
    /\[([^\]]+)\]\(([^)]+)\)/g,
    (_m, text, href) =>
      `<a href="${escapeHtml(href)}" target="_blank" rel="noopener noreferrer">${escapeHtml(text)}</a>`,
  );
}

export function renderRichText(content: RichText): string {
  if (typeof content === "string") {
    return linkifyMarkdown(content);
  }
  return content
    .map((part) => {
      if (typeof part === "string") return linkifyMarkdown(part);
      const href = escapeHtml(part.href);
      return `<a href="${href}" target="_blank" rel="noopener noreferrer">${escapeHtml(part.text)}</a>`;
    })
    .join("");
}