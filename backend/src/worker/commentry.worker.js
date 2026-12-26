import { Ball } from "../models/ball.model.js";
import { simulatorEvents } from "../simulator/simulator.js";
import { broadcastToMatch } from "../sockets/hub.js";

const LLM_API_URL = process.env.LLM_API_URL || "https://groq.com";
const LLM_API_KEY = process.env.LLM_API_KEY;
const LLM_MODEL = process.env.LLM_MODEL || "llama-3.1-8b-instant";

// Fast local fallback if LLM_API_KEY is missing or rate-limited
function buildFallbackCommentary(ball) {
    const bowler = ball.bowler.name;
    const batter = ball.batter.name;

    if (ball.wicket) {
        const fielderNote = ball.wicket.fielder ? ` by ${ball.wicket.fielder.name}` : "";
        return `OUT! ${bowler} strikes! ${batter} is dismissed (${ball.wicket.kind}${fielderNote}).`;
    }
    if (ball.extraType !== "none") {
        return `${bowler} strays with a ${ball.extraType}, ${ball.runs.total} extra run(s) added.`;
    }
    if (ball.runs.batter === 6) {
        return `MASSIVE SIX! ${batter} launches ${bowler} way over the boundary ropes!`;
    }
    if (ball.runs.batter === 4) {
        return `FOUR! Crisp timing from ${batter}, piercing the gap off ${bowler}!`;
    }
    if (ball.runs.batter === 0) {
        return `Good length from ${bowler}, defended solidly by ${batter} for no run.`;
    }
    return `${batter} works ${bowler} away for ${ball.runs.batter} run(s).`;
}

function buildPrompt(ball) {
    const eventDesc = ball.wicket
        ? `WICKET (${ball.wicket.kind}${ball.wicket.fielder ? `, fielder: ${ball.wicket.fielder.name}` : ""})`
        : ball.extraType !== "none"
        ? `Extra: ${ball.extraType}, ${ball.runs.total} total runs`
        : `${ball.runs.batter} runs`;

    return `Ball ${ball.over}.${ball.ballInOver} | Bowler: ${ball.bowler.name} to Batter: ${ball.batter.name} | Result: ${eventDesc} | Score: ${ball.score.runs}/${ball.score.wickets}.`;
}

async function generateCommentaryText(ball) {
    if (!LLM_API_KEY) {
        return buildFallbackCommentary(ball);
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 4000); // 4s hard timeout

    try {
        const response = await fetch(LLM_API_URL, {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
                Authorization: `Bearer ${LLM_API_KEY}`,
            },
            signal: controller.signal,
            body: JSON.stringify({
                model: LLM_MODEL,
                max_tokens: 60,
                temperature: 0.8,
                messages: [
                    {
                        role: "system",
                        content:
                            "You are an energetic live T20 cricket commentator. Write 1 vivid, punchy commentary sentence (max 180 characters) for the delivery. No hashtags or emojis.",
                    },
                    {
                        role: "user",
                        content: buildPrompt(ball),
                    },
                ],
            }),
        });

        if (!response.ok) {
            throw new Error(`LLM HTTP ${response.status}`);
        }

        const data = await response.json();
        const text = data.choices?.[0]?.message?.content?.trim();
        if (!text) throw new Error("Empty LLM response");

        // Enforce Ball schema's maxlength: 300
        return text.slice(0, 295);
    } finally {
        clearTimeout(timeout);
    }
}

async function processBallCommentary(ball) {
    try {
        const text = await generateCommentaryText(ball);

        const updated = await Ball.findByIdAndUpdate(
            ball._id,
            {
                $set: {
                    "commentary.text": text,
                    "commentary.status": "done",
                },
            },
            { returnDocument: "after" }
        ).lean();

        if (updated) {
            // Push the commentary patch to all connected clients watching this match
            broadcastToMatch(ball.match, {
                type: "ballCommentary",
                ballId: updated._id,
                seq: updated.seq,
                commentary: updated.commentary,
            });
        }
    } catch (err) {
        console.error(`Commentary failed for ball seq ${ball.seq}:`, err.message);

        // Save fallback text or mark failed so it never stays stuck in "pending"
        const fallback = buildFallbackCommentary(ball);
        await Ball.findByIdAndUpdate(ball._id, {
            $set: {
                "commentary.text": fallback,
                "commentary.status": "failed",
            },
        });

        broadcastToMatch(ball.match, {
            type: "ballCommentary",
            ballId: ball._id,
            seq: ball.seq,
            commentary: { text: fallback, status: "failed" },
        });
    }
}

let started = false;
let queue = Promise.resolve();

export function startCommentaryWorker() {
    if (started) return;
    started = true;

    simulatorEvents.on("ball", (ball) => {
        // Queue sequentially (or cap concurrency) to avoid free-tier API rate limits
        queue = queue
            .then(() => processBallCommentary(ball))
            .catch(() => {});
    });
}
