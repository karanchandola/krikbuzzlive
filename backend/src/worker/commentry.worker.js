import { Ball } from "../models/ball.model.js";
import { Match } from "../models/match.model.js";
import { simulatorEvents } from "../simulator/simulator.js";
import { broadcastToMatch, hasConnectedViewers } from "../sockets/hub.js";
import { generateCommentaryBatch, generateMatchSummary } from "../service/llm.service.js";
import { buildInningsFacts } from "../service/match.facts.js";

let started = false;
let queue = Promise.resolve();
const pendingBalls = [];
const BATCH_SIZE = 6;

async function updateCommentary(ball, text) {
    try {
        await Ball.updateOne(
            { _id: ball._id },
            { $set: { "commentary.text": text, "commentary.status": "done" } }
        );
        broadcastToMatch(ball.match, {
            type: "ballCommentary",
            ballId: ball._id,
            seq: ball.seq,
            commentary: { text, status: "done" },
        });
    } catch (error) {
        console.error(`Failed to update commentary for ball seq ${ball.seq}:`, error);
    }
}

async function processCommentaryBatch(balls) {
    if (!hasConnectedViewers(balls[0].match)) return;

    const lines = await generateCommentaryBatch(balls);
    if (!lines) return;

    await Promise.all(balls.map((ball, index) => updateCommentary(ball, lines[index])));
}

async function processInningsSummary({ matchId, cycle, innings }) {
    if (!hasConnectedViewers(matchId)) return;

    try {
        const [match, balls] = await Promise.all([
            Match.findById(matchId).select("title teams innings").lean(),
            Ball.find({ match: matchId, cycle, innings }).sort({ seq: 1 }).lean(),
        ]);
        if (!match || balls.length === 0) return;

        const facts = buildInningsFacts(match, balls, innings);
        const summary = await generateMatchSummary(facts);
        if (!summary) {
            console.error(`AI summary was unavailable or invalid for match ${matchId}, cycle ${cycle}, innings ${innings}`);
            return;
        }

        const savedSummary = { cycle, innings, summary };
        await Match.updateOne(
            { _id: matchId },
            [{
                $set: {
                    summaries: {
                        $slice: [{
                            $concatArrays: [
                                {
                                    $filter: {
                                        input: { $ifNull: ["$summaries", []] },
                                        as: "item",
                                        cond: {
                                            $not: {
                                                $and: [
                                                    { $eq: ["$$item.cycle", cycle] },
                                                    { $eq: ["$$item.innings", innings] },
                                                ],
                                            },
                                        },
                                    },
                                },
                                [savedSummary],
                            ],
                        }, -6],
                    },
                },
            }],
            { updatePipeline: true },
        );
        broadcastToMatch(matchId, { type: "inningsSummary", ...savedSummary });
    } catch (error) {
        console.error(`Failed to generate innings summary for match ${matchId}, cycle ${cycle}, innings ${innings}:`, error);
    }
}

export function startCommentaryWorker() {
    if (started) return;
    started = true;

    simulatorEvents.on("ball", (ball) => {
        pendingBalls.push(ball);
        if (pendingBalls.length < BATCH_SIZE) return;

        const batch = pendingBalls.splice(0, BATCH_SIZE);
        queue = queue.then(() => processCommentaryBatch(batch)).catch((error) => {
            console.error("Commentary batch failed:", error);
        });
    });

    simulatorEvents.on("inningsEnd", (event) => {
        if (pendingBalls.length > 0) {
            const finalBatch = pendingBalls.splice(0);
            queue = queue.then(() => processCommentaryBatch(finalBatch)).catch((error) => {
                console.error("Final commentary batch failed:", error);
            });
        }
        processInningsSummary(event);
    });
}
