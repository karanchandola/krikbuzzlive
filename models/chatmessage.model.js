import mongoose from "mongoose";

const chatMessageSchema = new mongoose.Schema({
    match: { 
        type: String, 
        ref: "Match", 
        required: true 
    },
    user: { 
        type: mongoose.Schema.Types.ObjectId, 
        ref: "User", 
        required: true 
    },
    userName: { 
        type: String, 
        required: true 
    }, // copied to avoid populate on every message
    text: { 
        type: String, 
        required: true, 
        trim: true, 
        maxlength: 300 
    },
    moderation: {
        // No default on purpose: a message cannot be saved without a decision
        status: { type: String, enum: ["approved", "blocked"], required: true },
        reason: { type: String, default: null },
    }, // we use ai or user moderation to review message is it appropriate or not if not then we block it and give reason for blocking.
}, { timestamps: true });

chatMessageSchema.index({ match: 1, "moderation.status": 1, createdAt: -1 });

export const ChatMessage = mongoose.models.ChatMessage || mongoose.model("ChatMessage", chatMessageSchema);