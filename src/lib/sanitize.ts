import sanitizeHtml from "sanitize-html";

const ALLOWED_TAGS = [
  "p",
  "br",
  "b",
  "strong",
  "i",
  "em",
  "u",
  "ul",
  "ol",
  "li",
  "blockquote",
  "pre",
  "code",
  "h1",
  "h2",
  "h3",
  "h4",
  "a",
  "table",
  "thead",
  "tbody",
  "tr",
  "th",
  "td",
  "hr",
  "div",
  "span",
];

/**
 * Strictly sanitizes raw email HTML:
 * - Removes scripts, styles, iframes, embeds, objects, forms, event handlers
 * - Blocks remote images/tracking pixels by stripping <img> tags
 * - Enforces safe link schemes (http/https/mailto) with noopener noreferrer
 */
export function sanitizeEmailHtml(rawHtml: string): string {
  return sanitizeHtml(rawHtml, {
    allowedTags: ALLOWED_TAGS,
    allowedAttributes: {
      a: ["href", "title", "target", "rel"],
      td: ["colspan", "rowspan"],
      th: ["colspan", "rowspan"],
    },
    allowedSchemes: ["http", "https", "mailto"],
    disallowedTagsMode: "discard",
    transformTags: {
      a: (tagName, attribs) => ({
        tagName,
        attribs: {
          ...attribs,
          target: "_blank",
          rel: "noopener noreferrer nofollow",
        },
      }),
    },
  }).trim();
}

export function htmlToPlainText(rawHtml: string): string {
  const withoutBlocks = rawHtml
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|li|tr|h[1-6]|blockquote)>/gi, "\n");
  const stripped = sanitizeHtml(withoutBlocks, {
    allowedTags: [],
    allowedAttributes: {},
  });
  return stripped
    .replace(/\r\n/g, "\n")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/**
 * Wraps untrusted email content in explicit structural delimiters and strips
 * control characters or delimiter spoofing attempts before passing to LLMs.
 */
export function wrapUntrustedEmailContent(content: string, maxLength = 8000): string {
  const sanitized = content
    .replace(/\u0000/g, "")
    .replace(/<\/?UNTRUSTED_EMAIL_DATA[^>]*>/gi, "[FILTERED_TAG]")
    .slice(0, maxLength);
  return `<UNTRUSTED_EMAIL_DATA>\n${sanitized}\n</UNTRUSTED_EMAIL_DATA>`;
}
