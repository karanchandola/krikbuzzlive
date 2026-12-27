import { Match } from "../models/match.model.js";
import ApiError from "../utils/ApiError.js";
import { ApiResponse } from "../utils/ApiResponse.js";
import { moderateChatMessage } from "../utils/chatmoderation.js";
import { broadcastToMatch } from "../sockets/hub.js";
import { ChatMessage } from "../models/chatmessage.model.js";
import redis from "../config/redis.config.js";
import { moderateMessage } from "../service/llm.service.js";

const sendMessage = async (req, res, next) => {
    try {
        // Rate limit for sending messages
        const messageratelimitkey = `message-rate-limit:${req.user._id}`;
        const rateLimitExceeded = Number(await redis.get(messageratelimitkey) || 0) >= 5; // limit to 5 messages per 10 seconds
        if (rateLimitExceeded) {
            throw new ApiError(429, "Message rate limit exceeded");
        }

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

        const localModeration = moderateChatMessage(text);
        const llmModeration = localModeration.status === "blocked"
            ? { allowed: false, reason: localModeration.reason }
            : await moderateMessage(text);
        const moderationStatus = localModeration.status === "blocked" || !llmModeration.allowed
            ? "blocked"
            : localModeration.status;
        const reason = moderationStatus === "blocked"
            ? llmModeration.reason ?? localModeration.reason
            : localModeration.reason;

        // Save every decision (approved or blocked) for audit/moderation logs
        const finalText = localModeration.sanitizedText ?? text;
        const message = await ChatMessage.create({
            match: matchId,
            user: req.user._id,
            username: req.user.username,
            text: finalText,
            moderation: {
                status: moderationStatus,
                reason,
            },
        });

        if (moderationStatus === "blocked") {
            throw new ApiError(400, "Your message was blocked by chat moderation", [
                reason,
            ]);
        }

        // Broadcast approved message to everyone in the match room
        if (moderationStatus === "approved" || moderationStatus === "censored") {
            broadcastToMatch(matchId, {
                type: "chatMessage",
                _id: message._id,
                match: message.match,
                user: message.user,
                username: message.username,
                text: message.text,
                createdAt: message.createdAt,
            });
        }

        const currentCount = await redis.incr(messageratelimitkey);
        if (currentCount === 1) {
            await redis.expire(messageratelimitkey, 10); // expire after 10 seconds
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
            "moderation.status": { $in: ["approved", "censored"] },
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
            .select("match user username text createdAt")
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