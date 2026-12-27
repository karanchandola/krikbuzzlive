import { Ball } from "../models/ball.model.js";
import { simulatorEvents } from "../simulator/simulator.js";
import { broadcastToMatch, hasConnectedViewers } from "../sockets/hub.js";
import { generateCommentaryBatch } from "../service/llm.service.js";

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
}
