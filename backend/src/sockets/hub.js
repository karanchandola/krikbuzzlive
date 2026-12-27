import { WebSocketServer, WebSocket } from "ws";
import { Match } from "../models/match.model.js";
import { Ball } from "../models/ball.model.js";
import { simulatorEvents } from "../simulator/simulator.js";

const rooms = new Map();
const matchCache = new Map();
const serializedBallCache = new Map();
const chatQueues = new Map();
const chatTimers = new Map();

const MAX_CACHED_BALLS = 512;
const MAX_SERIALIZED_BALLS = 1024;
const MAX_BUFFERED_BYTES = 512 * 1024;
const CHAT_BATCH_INTERVAL_MS = 1000;
const CHAT_SAMPLE_THRESHOLD = 50;
const CHAT_SAMPLE_SIZE = 25;
const MAX_QUEUED_CHAT = 500;

function sendEncoded(socket, encoded) {
    if (socket.readyState !== WebSocket.OPEN) return false;
    if (socket.bufferedAmount > MAX_BUFFERED_BYTES) {
        socket.close(1013, "Slow connection; reconnect with your last received seq");
        return false;
    }

    socket.send(encoded, (error) => {
        if (error) socket.terminate();
    });
    return true;
}

function cacheSerializedBall(ball) {
    const key = `${ball.match}:${ball.seq}`;
    const existing = serializedBallCache.get(key);
    if (existing) {
        serializedBallCache.delete(key);
        serializedBallCache.set(key, existing);
        return existing;
    }

    const encoded = JSON.stringify(ball);
    serializedBallCache.set(key, encoded);
    if (serializedBallCache.size > MAX_SERIALIZED_BALLS) {
        serializedBallCache.delete(serializedBallCache.keys().next().value);
    }
    return encoded;
}

function rememberBall(ball) {
    const matchId = String(ball.match);
    let cached = matchCache.get(matchId);
    if (!cached) {
        cached = {
            lastSeq: 0,
            cycle: ball.cycle,
            currentInnings: ball.innings,
            currentInningsStartSeq: ball.score?.legalBalls === 1 ? ball.seq : null,
            balls: [],
        };
        matchCache.set(matchId, cached);
    }

    const encoded = cacheSerializedBall(ball);
    cached.lastSeq = Math.max(cached.lastSeq, ball.seq);
    cached.cycle = ball.cycle;
    cached.balls.push({ ball, encoded });
    if (cached.balls.length > MAX_CACHED_BALLS) cached.balls.shift();
}

function updateMatchCache(state) {
    const matchId = String(state.matchId);
    const cached = matchCache.get(matchId) ?? {
        lastSeq: 0,
        cycle: state.cycle,
        currentInnings: state.currentInnings,
        currentInningsStartSeq: null,
        balls: [],
    };

    if (
        cached.cycle !== state.cycle
        || cached.currentInnings !== state.currentInnings
    ) {
        cached.currentInningsStartSeq = state.lastSeq + 1;
    }
    cached.lastSeq = state.lastSeq;
    cached.cycle = state.cycle;
    cached.currentInnings = state.currentInnings;
    matchCache.set(matchId, cached);
}

function mergeCachedBalls(cached, entries) {
    const bySeq = new Map(cached.balls.map((entry) => [entry.ball.seq, entry]));
    for (const entry of entries) bySeq.set(entry.ball.seq, entry);
    cached.balls = [...bySeq.values()]
        .sort((left, right) => left.ball.seq - right.ball.seq)
        .slice(-MAX_CACHED_BALLS);
}

function sendBall(socket, ball, encoded = cacheSerializedBall(ball)) {
    if (ball.seq <= socket.lastSeq) return;
    if (sendEncoded(socket, encoded)) socket.lastSeq = ball.seq;
}

export function broadcastToMatch(matchId, payload) {
    const encoded = JSON.stringify(payload);
    for (const socket of rooms.get(String(matchId)) ?? []) {
        sendEncoded(socket, encoded);
    }
}

function sampleMessages(messages, sampleSize) {
    if (messages.length <= sampleSize) return messages;
    return Array.from({ length: sampleSize }, (_, index) => {
        const sourceIndex = Math.round(index * (messages.length - 1) / (sampleSize - 1));
        return messages[sourceIndex];
    });
}

function flushChat(matchId) {
    chatTimers.delete(matchId);
    const queued = chatQueues.get(matchId);
    chatQueues.delete(matchId);
    if (!queued?.messages.length || !hasConnectedViewers(matchId)) return;

    const busy = queued.messages.length > CHAT_SAMPLE_THRESHOLD;
    const messages = busy
        ? sampleMessages(queued.messages, CHAT_SAMPLE_SIZE)
        : queued.messages;
    broadcastToMatch(matchId, {
        type: "chatBatch",
        messages,
        sampled: busy || queued.droppedCount > 0,
        omittedCount: queued.droppedCount + (queued.messages.length - messages.length),
    });
}

export function broadcastChatMessage(matchId, message) {
    const key = String(matchId);
    if (!hasConnectedViewers(key)) return;

    const queued = chatQueues.get(key) ?? { messages: [], droppedCount: 0 };
    queued.messages.push(message);
    if (queued.messages.length > MAX_QUEUED_CHAT) {
        queued.messages.shift();
        queued.droppedCount += 1;
    }
    chatQueues.set(key, queued);

    if (!chatTimers.has(key)) {
        chatTimers.set(key, setTimeout(() => flushChat(key), CHAT_BATCH_INTERVAL_MS));
    }
}

export function hasConnectedViewers(matchId) {
    for (const socket of rooms.get(String(matchId)) ?? []) {
        if (socket.readyState === WebSocket.OPEN) return true;
    }
    return false;
}

async function loadMatchCache(matchId) {
    const match = await Match.findById(matchId)
        .select("lastSeq cycle currentInnings")
        .lean();
    if (!match) return null;

    updateMatchCache({
        matchId,
        lastSeq: match.lastSeq,
        cycle: match.cycle,
        currentInnings: match.currentInnings,
    });
    return matchCache.get(String(matchId));
}

async function fetchMissedBalls(matchId, since, lastSeq, cached) {
    const earliestCachedSeq = cached.balls[0]?.ball.seq;
    const cacheCoversRange = since >= (earliestCachedSeq ?? lastSeq + 1) - 1;
    if (cacheCoversRange) {
        return cached.balls
            .filter(({ ball }) => ball.seq > since && ball.seq <= lastSeq)
            .map(({ ball, encoded }) => ({ ball, encoded }));
    }

    const balls = await Ball.find({
        match: matchId,
        seq: { $gt: since, $lte: lastSeq },
    }).sort({ seq: 1 }).lean();
    const entries = balls.map((ball) => {
        const message = { ...ball, type: "ball" };
        return { ball: message, encoded: cacheSerializedBall(message) };
    });
    mergeCachedBalls(cached, entries);
    return entries;
}

async function fetchCurrentInningsBalls(matchId, cached) {
    const earliestCachedSeq = cached.balls[0]?.ball.seq;
    if (
        cached.currentInningsStartSeq !== null
        && earliestCachedSeq !== undefined
        && cached.currentInningsStartSeq >= earliestCachedSeq
    ) {
        return cached.balls
            .filter(({ ball }) => ball.seq >= cached.currentInningsStartSeq)
            .map(({ ball, encoded }) => ({ ball, encoded }));
    }

    const balls = await Ball.find({
        match: matchId,
        cycle: cached.cycle,
        innings: cached.currentInnings,
        seq: { $lte: cached.lastSeq },
    }).sort({ seq: 1 }).lean();
    if (balls.length > 0) cached.currentInningsStartSeq = balls[0].seq;
    const entries = balls.map((ball) => {
        const message = { ...ball, type: "ball" };
        return { ball: message, encoded: cacheSerializedBall(message) };
    });
    mergeCachedBalls(cached, entries);
    return entries;
}

async function catchUp(socket, matchId, since, wantsHistory) {
    const cached = matchCache.get(matchId) ?? await loadMatchCache(matchId);
    if (!cached) return socket.close(1008, "Match not found");

    if (since !== null) {
        const missed = await fetchMissedBalls(matchId, since, cached.lastSeq, cached);
        for (const { ball, encoded } of missed) sendBall(socket, ball, encoded);
    } else if (wantsHistory) {
        const recent = await fetchCurrentInningsBalls(matchId, cached);
        for (const { ball, encoded } of recent) sendBall(socket, ball, encoded);
    }

    if (socket.buffer) {
        for (const ball of socket.buffer) sendBall(socket, ball);
        socket.buffer = null;
    }
}

export function initWebSocket(server) {
    const wss = new WebSocketServer({ server, path: "/ws", maxPayload: 1024 });

    wss.on("connection", (socket, req) => {
        const origin = req.headers.origin;
        if (process.env.CORS_ORIGIN && origin && origin !== process.env.CORS_ORIGIN) {
            return socket.close(1008, "Origin not allowed");
        }

        const params = new URL(req.url, "http://localhost").searchParams;
        const matchId = params.get("matchId");
        const rawSince = params.get("since");
        const since = rawSince === null ? null : Number(rawSince);

        if (!matchId || (since !== null && !(Number.isInteger(since) && since >= 0))) {
            return socket.close(1008, "Invalid matchId or since");
        }

        socket.lastSeq = since ?? 0;
        socket.buffer = [];
        socket.isAlive = true;

        if (!rooms.has(matchId)) rooms.set(matchId, new Set());
        rooms.get(matchId).add(socket);

        socket.on("pong", () => { socket.isAlive = true; });
        socket.on("error", (error) => console.error("Socket error:", error.message));
        socket.on("close", () => {
            rooms.get(matchId)?.delete(socket);
            if (rooms.get(matchId)?.size === 0) rooms.delete(matchId);
        });

        catchUp(socket, matchId, since, params.get("history") === "innings").catch((error) => {
            console.error("Catch-up failed:", error);
            socket.close(1011, "Try again");
        });
    });

    const onBall = (ball) => {
        rememberBall(ball);
        const encoded = cacheSerializedBall(ball);
        for (const socket of rooms.get(String(ball.match)) ?? []) {
            if (socket.buffer) socket.buffer.push(ball);
            else sendBall(socket, ball, encoded);
        }
    };
    const onMatchState = (state) => updateMatchCache(state);
    simulatorEvents.on("ball", onBall);
    simulatorEvents.on("matchState", onMatchState);

    const eventHandlers = {};
    for (const type of ["overScored", "inningsEnd", "matchEnd", "inningsSummary"]) {
        eventHandlers[type] = (data) => {
            broadcastToMatch(data.matchId, { ...data, type });
        };
        simulatorEvents.on(type, eventHandlers[type]);
    }

    const heartbeat = setInterval(() => {
        for (const socket of wss.clients) {
            if (!socket.isAlive) {
                socket.terminate();
                continue;
            }
            socket.isAlive = false;
            socket.ping();
        }
    }, 30000);

    wss.on("close", () => {
        clearInterval(heartbeat);
        for (const timer of chatTimers.values()) clearTimeout(timer);
        chatTimers.clear();
        chatQueues.clear();
        simulatorEvents.off("ball", onBall);
        simulatorEvents.off("matchState", onMatchState);
        for (const [type, handler] of Object.entries(eventHandlers)) {
            simulatorEvents.off(type, handler);
        }
    });

    return wss;
}