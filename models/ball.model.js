import mongoose, { Schema } from "mongoose";

// Name is copied in, so feed and stats queries need no joins
const playerRefSchema = new Schema({
    playerId: {
        type: String,
        required: true
    },
    name: {
        type: String,
        required: true
    },
}, { _id: false });

const ballSchema = new Schema({
    match: { type: String, ref: "Match", required: true },
    cycle: { type: Number, required: true, default: 1 },
    seq: { type: Number, required: true, min: 1 },
    innings: { type: Number, required: true, min: 1, max: 2 },
    over: { type: Number, required: true, min: 1 },       // 1-based
    ballInOver: { type: Number, required: true, min: 1 }, // legal ball position; repeats after wide/no-ball
    ballNumber: { type: Number, required: true, min: 1 }, // 1-based
    batter: { type: playerRefSchema, required: true },
    nonStriker: { type: playerRefSchema, required: true },
    bowler: { type: playerRefSchema, required: true },

    runs: {
        batter: { type: Number, default: 0, min: 0 },
        extras: { type: Number, default: 0, min: 0 },
        total: { type: Number, default: 0, min: 0 },
    },
    extraType: {
        type: String,
        enum: ["none", "wide", "noball", "bye", "legbye"],
        default: "none"
    },
    isLegal: { type: Boolean },

    wicket: {
        type: new Schema({
            kind: {
                type: String,
                enum: ["bowled", "caught", "lbw", "runout", "stumped", "hitwicket", "retired", "other"],
                required: true
            },

            playerOut: { type: playerRefSchema, required: true },
            fielder: playerRefSchema,
        }, { _id: false }),
        default: null,
    },

    // Score of the innings right after this ball
    score: {
        runs: { type: Number, required: true, min: 0 },
        wickets: { type: Number, required: true, min: 0, max: 10 },
        legalBalls: { type: Number, required: true },
    },

    // Filled in later by the LLM, so it never blocks the live feed
    commentary: {
        text: { type: String, default: null, maxlength: 300 },
        status: {
            type: String,
            enum: ["pending", "done", "failed"],
            default: "pending"
        },
    },
}, { timestamps: true });


ballSchema.pre("validate", function () {
    this.runs.total = this.runs.batter + this.runs.extras;
    this.isLegal = !["wide", "noball"].includes(this.extraType);
});

ballSchema.index({ match: 1, cycle: 1, seq: -1 }, { unique: true }); // catch-up: ?since=<seq>
ballSchema.index({ match: 1, cycle: 1, innings: 1, over: 1 }); // over scoring and stats

// Note: .lean() skips this, so add type: "ball" yourself on lean results
ballSchema.set("toJSON", {
    transform: (_doc, ret) => {
        ret.type = "ball";
        delete ret.__v;
        return ret;
    },
});

export const Ball = mongoose.models.Ball || mongoose.model("Ball", ballSchema);