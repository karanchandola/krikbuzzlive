import mongoose from "mongoose";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";

const userSchema = new mongoose.Schema({
    username: {
        type: String,
        required: true,
        lowercase: true,
        trim: true,
        minlength: 4,
        maxlength: 50,
        unique: true, // also creates the index
    },
    email: {
        type: String,
        required: true,
        unique: true, // also creates the index
        lowercase: true,
        trim: true,
        maxlength: 254,
        match: [/^[^\s@]+@[^\s@]+\.[^\s@]+$/, "Invalid email"],
    },
    password: {
        type: String,
        required: [true, "Password is required"],
        minlength: [8, "Password must be at least 8 characters"],
        validate: {
            // bcrypt silently ignores everything after 72 bytes
            validator: (v) => Buffer.byteLength(v, "utf8") <= 72,
            message: "Password is too long",
        },
        select: false, // never returned unless you ask with .select("+password")
    },
    role: {
        type: String,
        enum: ["fan", "admin", "moderator"],
        default: "fan",
    },
    refreshToken: {
        type: String,
        default: null,
        select: false, // never returned unless you ask with .select("+refreshToken")
    }
}, { timestamps: true });

userSchema.pre("save", async function () {
    if (!this.isModified("password")) return;
    this.password = await bcrypt.hash(this.password, 12);
});

userSchema.methods.isPasswordCorrect = async function (password) {
    if (!this.password) throw new Error("Password field not selected on user document");
    return bcrypt.compare(password, this.password);
};

userSchema.methods.generateAccessToken = function () {
    return jwt.sign(
        { 
            _id: this._id,
            email: this.email,
            name: this.username, 
            role: this.role 
        },
        process.env.ACCESS_TOKEN_SECRET,
        { 
            algorithm: "HS256", 
            expiresIn: process.env.ACCESS_TOKEN_EXPIRES_IN || "1d" 
        }
    );
};

userSchema.methods.generateRefreshToken = function () {
    return jwt.sign(
        { _id: this._id },
        process.env.REFRESH_TOKEN_SECRET,
        {
            algorithm: "HS256",
            expiresIn: process.env.REFRESH_TOKEN_EXPIRES_IN || "7d",
        }
    );
};


userSchema.set("toJSON", {
    transform: (_doc, ret) => {
        delete ret.password;
        delete ret.refreshToken;
        delete ret.__v;
        return ret;
    },
});

export const User = mongoose.model("User", userSchema);