import mongoose, {Schema} from "mongoose";


const playerSchema = new Schema({
    playerId: { 
        type: String, 
        required: true 
    },
    name: { 
        type: String, 
        required: true, 
        trim: true 
    },
}, { _id: false });

const teamSchema = new Schema({
    name: { 
        type: String, 
        required: true, 
        trim: true 
    },
    shortName: { 
        type: String, 
        required: true, 
        uppercase: true, 
        maxlength: 4 
    },
    players: [playerSchema],
}, { _id: false });

// Scoreboard of one innings, updated after every ball
const inningsSchema = new Schema({
    number: { 
        type: Number, 
        required: true, 
        min: 1, 
        max: 2 
    },
    battingTeam: { 
        type: String, 
        required: true 
    }, // team shortName
    bowlingTeam: { 
        type: String, 
        required: true 
    },
    runs: { 
        type: Number, 
        default: 0, 
        min: 0 
    },
    wickets: { 
        type: Number, 
        default: 0, 
        min: 0, 
        max: 10 
    },
    legalBalls: { 
        type: Number, 
        default: 0, 
        min: 0 
    },
    completed: { 
        type: Boolean, 
        default: false 
    },
    summary: { // G2: AI innings summary
        text: String,
        highlights: [String],
    },
}, { _id: false, toJSON: { virtuals: true }, toObject: { virtuals: true } });

const inningsSummarySchema = new Schema({
    cycle: { type: Number, required: true },
    innings: { type: Number, required: true },
    summary: {
        text: { type: String, required: true },
        highlights: { type: [String], required: true, validate: [(items) => items.length === 3, "A summary needs exactly three highlights"] },
    },
}, { _id: false });



inningsSchema.virtual("overs").get(function () {
    return `${Math.floor(this.legalBalls / 6)}.${this.legalBalls % 6}`;
});


inningsSchema.virtual("runRate").get(function () {
    return this.legalBalls ? Number(((this.runs * 6) / this.legalBalls).toFixed(2)) : 0;
});

const matchSchema = new mongoose.Schema({
    // String id so that /api/matches/demo works directly
    _id: { 
        type: String,
        default: () => new mongoose.Types.ObjectId().toString() 
    },
    title: { 
        type: String, 
        required: true, 
        trim: true 
    },
    teams: {
        type: [teamSchema],
        validate: [(v) => v.length === 2, "A match needs exactly 2 teams"],
    },
    status: { 
        type: String, 
        enum: ["scheduled", "live", "innings_break", "completed"], 
        default: "scheduled", 
        index: true 
    },
    oversPerInnings: { 
        type: Number, 
        default: 20, 
        min: 1 
    },
    innings: [inningsSchema],
    summaries: { type: [inningsSummarySchema], default: [] },
    currentInnings: { 
        type: Number, 
        default: 1,
        min: 1,
        max: 2
    },
    // Simulator state (striker, bowler, etc.) so a restart can resume
    crease: { 
        type: Schema.Types.Mixed, 
        default: null 
    },

    // Last sequence number given to a ball. Only ever goes up, even when the demo loops.
    lastSeq: { type: Number, default: 0 },
    // Incremented when a prediction claims its open-over window.
    predictionRevision: { type: Number, default: 0 },
    // Demo loop counter: separates balls and predictions of each replay
    cycle: { type: Number, default: 1 },
    simulatorLockOwner: { type: String, select: false },
    simulatorLockUntil: { type: Date, select: false },

    // The only over that accepts predictions right now (null = closed)
    openOver: {
        type: new Schema({
            innings: { type: Number, required: true },
            over: { type: Number, required: true }, // 1-based
        }, { _id: false }),
        default: null,
    },
}, { timestamps: true });

export const Match = mongoose.model("Match", matchSchema);