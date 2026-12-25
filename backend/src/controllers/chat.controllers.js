import { Match } from "../models/match.model";
import ApiError from "../utils/ApiError";
import { ApiResponse } from "../utils/ApiResponse";
import { moderateChatMessage } from "../utils/chatmoderation";


const sendMessage = async (req, res, next) => {
    try {
        const { matchId } = req.params;
        const text = typeof req.body.text === "string" ? req.body.text.trim() : "";

        if (!text) {
            throw new ApiError(400, "Message text is required");
        }
        if (text.length > 300) {
            throw new ApiError(400, "Message cannot exceed 300 characters");
        }

        const matchExists = await Match.exists({ _id: matchId });
        if (!matchExists) {
            throw new ApiError(404, "Match not found");
        }

        const moderation = moderateChatMessage(text);

        // Save every decision (approved or blocked) for audit/moderation logs
        const message = await ChatMessage.create({
            match: matchId,
            user: req.user._id,
            username: req.user.username,
            text,
            moderation,
        });

        if (moderation.status === "blocked") {
            throw new ApiError(400, "Your message was blocked by chat moderation", [
                moderation.reason,
            ]);
        }

        // Broadcast approved message to everyone in the match room
        const io = req.app.get("io");
        if (io) {
            io.to(`match:${matchId}`).emit("chatMessage", {
                _id: message._id,
                match: message.match,
                user: message.user,
                username: message.username,
                text: message.text,
                createdAt: message.createdAt,
            });
        }

        return res
            .status(201)
            .json(new ApiResponse(201, "Message sent successfully", message));
    } catch (error) {
        if (error instanceof ApiError) return next(error);
        return next(new ApiError(500, "Failed to send message", [error?.message]));
    }
};

const getMatchMessages = async (req, res, next) => {
    try {
        const { matchId } = req.params;
        const limit = Math.min(Math.max(Number(req.query.limit) || 50, 1), 100);
        const { before } = req.query;

        const query = {
            match: matchId,
            "moderation.status": "approved",
        };

        // Cursor pagination for scrolling up to older messages
        if (before) {
            const beforeDate = new Date(before);
            if (Number.isNaN(beforeDate.getTime())) {
                throw new ApiError(400, "Invalid 'before' timestamp");
            }
            query.createdAt = { $lt: beforeDate };
        }

        // Uses your { match: 1, "moderation.status": 1, createdAt: -1 } index
        const messages = await ChatMessage.find(query)
            .sort({ createdAt: -1 })
            .limit(limit)
            .select("match user userName text createdAt")
            .lean();

        // Reverse so frontend receives oldest -> newest in chronological order
        messages.reverse();

        return res
            .status(200)
            .json(new ApiResponse(200, "Messages fetched successfully", messages));
    } catch (error) {
        if (error instanceof ApiError) return next(error);
        return next(new ApiError(500, "Failed to fetch messages", [error?.message]));
    }
};

export { 
    sendMessage, 
    getMatchMessages 
};