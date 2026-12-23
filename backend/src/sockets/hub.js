import { WebSocketServer, WebSocket } from "ws";
import { Match } from "../models/match.model.js";
import { Ball } from "../models/ball.model.js";
import { simulatorEvents } from "../simulator/simulator.js";

const rooms = new Map(); // matchId -> Set of sockets

function send(socket, message) {
    if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(message));
}

function sendBall(socket, ball) {
    if (ball.seq <= socket.lastSeq) return; // already sent
    socket.lastSeq = ball.seq;
    send(socket, ball);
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

    socket.buffer.forEach((ball) => sendBall(socket, ball));
    socket.buffer = null; // from now on, live balls go straight out
}

export function initWebSocket(server) {
    const wss = new WebSocketServer({ server, path: "/ws", maxPayload: 1024 });

    wss.on("connection", (socket, req) => {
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

        // Join BEFORE reading the database, so no ball can slip through the gap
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
    simulatorEvents.on("ball", (ball) => {
        for (const socket of rooms.get(String(ball.match)) ?? []) {
            if (socket.buffer) socket.buffer.push(ball);
            else sendBall(socket, ball);
        }
    });

    for (const type of ["overScored", "inningsEnd"]) {
        simulatorEvents.on(type, (data) => {
            for (const socket of rooms.get(data.matchId) ?? []) send(socket, { ...data, type });
        });
    }

    // Drop dead connections (phones that lost network)
    const heartbeat = setInterval(() => {
        for (const socket of wss.clients) {
            if (!socket.isAlive) { socket.terminate(); continue; }
            socket.isAlive = false;
            socket.ping();
        }
    }, 30000);
    wss.on("close", () => clearInterval(heartbeat));

    return wss;
}