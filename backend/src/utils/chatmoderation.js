import {
  RegExpMatcher,
  TextCensor,
  englishDataset,
  englishRecommendedTransformers,
} from "obscenity";

// 1. Pre-compile profanity matcher once at startup (O(1) reuse per message)
const profanityMatcher = new RegExpMatcher({
  ...englishDataset.build(),
  ...englishRecommendedTransformers,
});

const censor = new TextCensor();

// 2. Patterns for code execution, XSS, or malicious links
const EXECUTION_PATTERNS = [
  /<\s*script\b[^>]*>/i,                 // <script> tags
  /\bon\w+\s*=/i,                         // inline event handlers: onclick=, onerror=
  /\b(javascript|data|vbscript):/i,       // dangerous URI schemes
  /\b(eval|Function|setTimeout|setInterval)\s*\(/i, // JS execution calls
  /(\$\{|\{\{).*(\}|\}\})/,               // template injection ${...} or {{...}}
  /(https?:\/\/[^\s]+|www\.[^\s]+)/i,     // links/phishing URLs (optional: block in live chat)
];

// 3. Optional: Custom domain-specific slurs or Hinglish/regional toxic words
const CUSTOM_BLOCKED_WORDS = new Set([
  // add lowercase exact words here
]);

export function moderateChatMessage(rawText) {
  if (typeof rawText !== "string") {
    return { allowed: false, reason: "Invalid message format." };
  }

  // Strip invisible control/zero-width characters
  const cleaned = rawText
    .replace(/[\u200B-\u200D\uFEFF]/g, "")
    .trim();

  if (!cleaned) {
    return { allowed: false, reason: "Message cannot be empty." };
  }

  if (cleaned.length > 300) {
    return { allowed: false, reason: "Message exceeds 300 characters." };
  }

  // Check for code execution / XSS / link injection
  for (const pattern of EXECUTION_PATTERNS) {
    if (pattern.test(cleaned)) {
      return {
        status: "blocked",
        reason: "Message contains blocked code, HTML, or links.",
      };
    }
  }

  // Check custom dictionary (token-level check)
  const tokens = cleaned.toLowerCase().split(/[\s.,!?'"()\-_/]+/);
  for (const token of tokens) {
    if (CUSTOM_BLOCKED_WORDS.has(token)) {
      return {
        status: "blocked",
        reason: "Message contains prohibited language.",
      };
    }
  }

  // Check built-in profanity & obfuscated slurs
  const matches = profanityMatcher.getAllMatches(cleaned);
  if (matches.length > 0) {

    // return {
    //   allowed: false,
    //   reason: "Keep the chat respectful. Toxic language is not allowed.",
    // };

    // Option B: Mask with asterisks instead of blocking:
    return { status: "censored", sanitizedText: censor.applyTo(cleaned, matches), reason: "Message contains inappropriate language." };
  }

  // Escape HTML entities before storing/broadcasting as defense-in-depth
  const safeText = cleaned
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");

  return {
    status: "approved",
    sanitizedText: safeText,
    reason: "Message is clean and approved.",
  };
}
