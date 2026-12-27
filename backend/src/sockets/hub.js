import { WebSocketServer, WebSocket } from "ws";
import { Match } from "../models/match.model.js";
import { Ball } from "../models/ball.model.js";
import { simulatorEvents } from "../simulator/simulator.js";

const rooms = new Map(); // matchId -> Set of sockets

function send(socket, message) {
    if (socket.readyState === WebSocket.OPEN) {
        socket.send(JSON.stringify(message));
    }
}

function sendBall(socket, ball) {
    if (ball.seq <= socket.lastSeq) return; // already sent
    socket.lastSeq = ball.seq;
    send(socket, ball);
}

// Exported so REST controllers (like chat.controller.js) can broadcast to a match room
export function broadcastToMatch(matchId, payload) {
    for (const socket of rooms.get(String(matchId)) ?? []) {
        send(socket, payload);
    }
}

export function hasConnectedViewers(matchId) {
    return [...(rooms.get(String(matchId)) ?? [])]
        .some((socket) => socket.readyState === WebSocket.OPEN);
}

// Send missed balls first, then the live ones that arrived meanwhile
async function catchUp(socket, matchId, since, wantsHistory) {
    const match = await Match.findById(matchId).select("lastSeq cycle currentInnings").lean();
    if (!match) return socket.close(1008, "Match not found");

    if (since !== null || wantsHistory) {
        const filter = { match: matchId, seq: { $gt: since ?? 0, $lte: match.lastSeq } };
        if (since === null) {
            filter.cycle = match.cycle;
            filter.innings = match.currentInnings;
        }
        const missed = await Ball.find(filter).sort({ seq: 1 }).lean();
        for (const ball of missed) sendBall(socket, { ...ball, type: "ball" });
    }

    if (socket.buffer) {
        socket.buffer.forEach((ball) => sendBall(socket, ball));
        socket.buffer = null; // from now on, live balls go straight out
    }
}

export function initWebSocket(server) {
    const wss = new WebSocketServer({ server, path: "/ws", maxPayload: 1024 });


    wss.on("connection", (socket, req) => {
        // 1. Origin check (ws bypasses Express cors middleware)
        const origin = req.headers.origin;
        if (process.env.CORS_ORIGIN && origin && origin !== process.env.CORS_ORIGIN) {
            return socket.close(1008, "Origin not allowed");
        }

        const params = new URL(req.url, "http://localhost").searchParams;
        const matchId = params.get("matchId");
        const raw = params.get("since");
        const since = raw === null ? null : Number(raw);

        if (!matchId || (since !== null && !(Number.isInteger(since) && since >= 0))) {
            return socket.close(1008, "Invalid matchId or since");
        }

        socket.lastSeq = since ?? 0;
        socket.buffer = [];
        socket.isAlive = true;

        // 2. Join BEFORE reading the database so no ball slips through the gap
        if (!rooms.has(matchId)) rooms.set(matchId, new Set());
        rooms.get(matchId).add(socket);

        socket.on("pong", () => (socket.isAlive = true));
        socket.on("error", (err) => console.error("Socket error:", err.message));
        socket.on("close", () => {
            rooms.get(matchId)?.delete(socket);
            if (rooms.get(matchId)?.size === 0) rooms.delete(matchId);
        });

        catchUp(socket, matchId, since, params.get("history") === "innings").catch((err) => {
            console.error("Catch-up failed:", err);
            socket.close(1011, "Try again");
        });
    });

    // 3. Simulator event handlers (stored as references so they clean up on close)
    const onBall = (ball) => {
        for (const socket of rooms.get(String(ball.match)) ?? []) {
            if (socket.buffer) socket.buffer.push(ball);
            else sendBall(socket, ball);
        }
    };

    const eventHandlers = {};
    for (const type of ["overScored", "inningsEnd", "matchEnd"]) {
        eventHandlers[type] = (data) => {
            broadcastToMatch(data.matchId, { ...data, type });
        };
        simulatorEvents.on(type, eventHandlers[type]);
    }
    simulatorEvents.on("ball", onBall);

    // 4. Drop dead connections (phones that lost network)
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
        simulatorEvents.off("ball", onBall);
        for (const [type, handler] of Object.entries(eventHandlers)) {
            simulatorEvents.off(type, handler);
        }
    });

    return wss;
}
