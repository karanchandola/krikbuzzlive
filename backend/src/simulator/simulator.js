import { EventEmitter } from "node:events";
import { randomUUID } from "node:crypto";
import { Match } from "../../src/models/match.model.js";
import { Ball } from "../../src/models/ball.model.js";
import { Prediction } from "../../src/models/prediction.model.js";
import { generateBall } from "./generateBall.js";
import { createInnings, applyBall } from "./matchRules.js";
import { demoTeams } from "./demoTeams.js";
import { templateCommentary } from "../service/llm.service.js";
import { lockOpenOver } from "../service/prediction-window.js";
import { acquireSimulatorLease, releaseSimulatorLease } from "../service/simulator-lease.js";
import { createSimulatedBall } from "../service/simulated-ball-persistence.js";

const MATCH_ID = "demo";
const DELAY_MS = 2000;
const SIMULATOR_OWNER = randomUUID();
const DUPLICATE_WARNING_INTERVAL_MS = 30_000;

// The WebSocket hub and AI services listen here: "ball", "overScored", "inningsEnd"
export const simulatorEvents = new EventEmitter();

function startInnings(match, number) {
    const { teams } = match.toObject();
    const [batting, bowling] = number === 1 ? teams : [teams[1], teams[0]];
    const { innings, crease } = createInnings(number, batting, bowling, match.oversPerInnings);
    match.innings.push(innings);
    match.currentInnings = number;
    match.crease = crease;
}

// First start, and every demo loop. lastSeq is never reset.
function resetMatch(match) {
    match.innings = [];
    match.status = "live";
    startInnings(match, 1);
    match.openOver = { innings: 1, over: 1 };
}

async function loadMatch() {
    let match = await Match.findById(MATCH_ID);
    if (!match) {
        match = new Match({ _id: MATCH_ID, title: "Mumbai Mavericks vs Delhi Dynamos", teams: demoTeams });
        resetMatch(match);
        await match.save();
    }
    return match;
}

async function scoreOver({ cycle }, innings, over) {
    const filter = { match: MATCH_ID, cycle, innings, over };
    const balls = await Ball.find(filter).lean();
    const runs = balls.reduce((sum, b) => sum + b.runs.total, 0);
    const actual = runs <= 5 ? 0 : runs <= 10 ? 1 : 2;

    // 10 for the right bucket, 3 for the neighbouring one, otherwise 0
    for (const [i, bucket] of ["0-5", "6-10", "11+"].entries()) {
        const distance = Math.abs(i - actual);
        const points = distance === 0 ? 10 : distance === 1 ? 3 : 0;
        await Prediction.updateMany({ ...filter, bucket, points: null }, { points, actualRuns: runs });
    }
    simulatorEvents.emit("overScored", { matchId: MATCH_ID, cycle, innings, over, runs });
}

async function playBall() {
    const match = await loadMatch();

    if (match.status === "completed") {
        resetMatch(match);
        await match.save();
    }
    const cycle = match.cycle; // the cycle this ball belongs to

    // Remove a half-saved ball left by a crash, so its seq can be used again
    await Ball.deleteMany({ match: MATCH_ID, seq: { $gt: match.lastSeq } });

    const current = match.innings[match.currentInnings - 1];
    const { teams } = match.toObject();
    const target = current.number === 2 ? match.innings[0].runs + 1 : null;

    const result = applyBall({
        innings: current.toObject({ virtuals: false }),
        crease: match.crease,
        battingTeam: teams.find((t) => t.shortName === current.battingTeam),
        bowlingTeam: teams.find((t) => t.shortName === current.bowlingTeam),
        oversPerInnings: match.oversPerInnings,
        target,
    }, generateBall());

    const { innings, over } = result.ball;

    // Lock this over BEFORE its first ball is stored, and open the following one
    if (match.openOver?.innings === innings && match.openOver?.over === over) {
        const isLastOver = over >= match.oversPerInnings;
        const nextOpenOver = !isLastOver ? { innings, over: over + 1 }
            : innings === 1 ? { innings: 2, over: 1 }
                : null;
        const locked = await lockOpenOver(Match, {
            matchId: MATCH_ID,
            cycle,
            innings,
            over,
            nextOpenOver,
        });
        if (!locked) {
            throw new Error("Match over state changed while starting a delivery");
        }
        match.openOver = nextOpenOver;
    }

    const ball = await createSimulatedBall(Ball, {
        ...result.ball,
        match: MATCH_ID,
        cycle,
        seq: match.lastSeq + 1,
        commentary: {
            text: templateCommentary(result.ball),
            status: "done",
        },
    });
    if (!ball) {
        const now = Date.now();
        if (now - lastDuplicateWarningAt >= DUPLICATE_WARNING_INTERVAL_MS) {
            console.warn(
                `Skipped duplicate demo ball sequence ${cycle}:${match.lastSeq + 1}; verify that only one simulator writer is active.`,
            );
            lastDuplicateWarningAt = now;
        }
        return null;
    }

    const { runs, wickets, legalBalls, completed } = result.innings;
    current.set({ runs, wickets, legalBalls, completed });
    match.crease = result.crease;
    match.lastSeq = ball.seq;

    if (result.inningsEnded) {
        if (innings === 1) {
            startInnings(match, 2);
            match.openOver = { innings: 2, over: 1 }; // also covers an early all out
        } else {
            match.status = "completed";
            match.cycle += 1;   // next loop starts accepting predictions
            match.openOver = { innings: 1, over: 1 };
        }
    }
    await match.save();

    simulatorEvents.emit("ball", ball.toJSON());
    simulatorEvents.emit("matchState", {
        matchId: MATCH_ID,
        lastSeq: match.lastSeq,
        cycle: match.cycle,
        currentInnings: match.currentInnings,
        status: match.status,
    });
    
    if (result.overEnded || result.inningsEnded) await scoreOver({ cycle }, innings, over);
    if (result.inningsEnded) {
        // Delete predictions for future overs in this innings that were never bowled
        const { deletedCount } = await Prediction.deleteMany({
            match: MATCH_ID,
            cycle,   
            innings,
            over: { $gt: over },
        });

        simulatorEvents.emit("inningsEnd", {
            matchId: MATCH_ID,
            cycle,
            innings,
            voidedOversFrom: over + 1,
            voidedCount: deletedCount,
        });
    }
    return ball;
}

// One ball at a time, even if the admin /simulate route calls during the loop
let queue = Promise.resolve();
let lastDuplicateWarningAt = 0;
export function bowlOneBall() {
    const next = queue.then(async () => {
        if (!(await acquireSimulatorLease(Match, SIMULATOR_OWNER))) return null;
        try {
            return await playBall();
        } finally {
            await releaseSimulatorLease(Match, SIMULATOR_OWNER);
        }
    });
    queue = next.catch(() => { });
    return next;
}

let running = false;
let timer = null;

export async function startSimulator({ broadcast } = {}) {
    if (running) return;
    running = true;
    const loop = async () => {
        try {
            const ball = await bowlOneBall();
            if (ball) broadcast?.(MATCH_ID, ball.toJSON());
        } catch (error) {
            console.error("Simulator error:", error);
        }
        if (running) timer = setTimeout(loop, DELAY_MS);
    };
    await loop();
}

export function stopSimulator() {
    running = false;
    clearTimeout(timer);
}