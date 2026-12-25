import {
    RegExpMatcher,
    TextCensor,
    englishDataset,
    englishRecommendedTransformers,
} from "obscenity";

const profanityMatcher = new RegExpMatcher({
    ...englishDataset.build(),
    ...englishRecommendedTransformers,
});

const censor = new TextCensor();

const EXECUTION_PATTERNS = [
    /<\s*script\b[^>]*>/i,
    /\bon\w+\s*=/i,
    /\b(javascript|data|vbscript):/i,
    /\b(eval|Function|setTimeout|setInterval)\s*\(/i,
    /(\$\{|\{\{).*(\}|\}\})/,
    /(https?:\/\/[^\s]+|www\.[^\s]+)/i,
];

const CUSTOM_BLOCKED_WORDS = new Set([
    // add lowercase exact words here
]);

export function moderateChatMessage(rawText) {
    if (typeof rawText !== "string") {
        return { status: "blocked", reason: "Invalid message format." };
    }

    // Strip invisible zero-width characters
    const cleaned = rawText.replace(/[\u200B-\u200D\uFEFF]/g, "").trim();

    if (!cleaned) {
        return { status: "blocked", reason: "Message cannot be empty." };
    }

    if (cleaned.length > 300) {
        return { status: "blocked", reason: "Message exceeds 300 characters." };
    }

    for (const pattern of EXECUTION_PATTERNS) {
        if (pattern.test(cleaned)) {
            return {
                status: "blocked",
                reason: "Message contains blocked code, HTML, or links.",
            };
        }
    }

    const tokens = cleaned.toLowerCase().split(/[\s.,!?'"()\-_/]+/);
    for (const token of tokens) {
        if (CUSTOM_BLOCKED_WORDS.has(token)) {
            return {
                status: "blocked",
                reason: "Message contains prohibited language.",
            };
        }
    }

    const matches = profanityMatcher.getAllMatches(cleaned);
    if (matches.length > 0) {
        return {
            status: "censored",
            sanitizedText: censor.applyTo(cleaned, matches),
            reason: "Message contained profanity and was censored.",
        };
    }

    return {
        status: "approved",
        sanitizedText: cleaned,
        reason: null,
    };
}
