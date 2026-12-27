import { User } from "../models/user.model.js";
import ApiError from "../utils/ApiError.js";
import { ApiResponse } from "../utils/ApiResponse.js";
import Jwt from "jsonwebtoken";

const generateAccessandRefreshTokens = async (userId) => {
    try {
        const user = await User.findById(userId);
        if (!user) {
            throw new ApiError(404, "User not found", ["userId"]);
        }

        const accessToken = user.generateAccessToken();
        const refreshToken = user.generateRefreshToken();
        const updateResult = await User.updateOne(
            { _id: userId },
            { $set: { refreshToken } }
        );

        if (updateResult.matchedCount === 0) {
            throw new ApiError(404, "User not found", ["userId"]);
        }

        return { accessToken, refreshToken };
    } catch (error) {
        throw new ApiError(500, "Internal Server Error", ["Failed to generate tokens", error?.message || ""]);
    }
}


const registerUser = async (req, res) => {
    try {
        const { name, email, password } = req.body;

        if (![name, email, password].every(
            field => typeof field === "string" && field.trim() !== ""
        )) {
            throw new ApiError(400, "All fields are required", ["email", "password", "name"]);
        }
        if (name.trim().length < 4) {
            throw new ApiError(400, "Name must be at least 4 characters", ["name"]);
        }

        const username = name.trim().toLowerCase();
        const userExists = await User.findOne({
            $or: [{ username }, { email }]
        });

        if (userExists) {
            throw new ApiError(409, "User already exists", ["name", "email"]);
        }

        const newUser = await User.create({
            username,
            email,
            password,
        }) //here we are not provding role because by default it will be fan, and our admin will create other admin and moderator accounts, it will not be created from here to protect the admin and moderator accounts from being created by anyone.

        if (!newUser) {
            throw new ApiError(500, "Failed to register user", ["User creation failed"]);
        }

        const { accessToken, refreshToken } = await generateAccessandRefreshTokens(newUser._id);
        const userCreated = await User.findById(newUser._id).select("-password -refreshToken");
        const cookieOptions = { httpOnly: true, secure: true, sameSite: "none" };

        return res.status(201)
            .cookie("accessToken", accessToken, { ...cookieOptions, maxAge: 15 * 60 * 1000 })
            .cookie("refreshToken", refreshToken, { ...cookieOptions, maxAge: 7 * 24 * 60 * 60 * 1000 })
            .json({
                token: accessToken,
                user: {
                    _id: userCreated._id,
                    name: userCreated.username,
                    email: userCreated.email,
                    role: userCreated.role,
                },
            });

    } catch (error) {
        if (error instanceof ApiError) throw error;
        throw new ApiError(500, "Internal Server Error", ["Failed to register user", error?.message || ""]);
    }
}

const loginUser = async (req, res) => {
    try {
        const { email, password } = req.body;

        if (![email, password].every(
            field => typeof field === "string" && field.trim() !== ""
        )) {
            throw new ApiError(400, "All fields are required", ["email", "password"]);
        }

        const user = await User.findOne({ email: email.trim().toLowerCase() }).select("+password +refreshToken");

        if (!user) {
            throw new ApiError(401, "User not found", ["email"]);
        }

        const isPasswordCorrect = await user.isPasswordCorrect(password);

        if (!isPasswordCorrect) {
            throw new ApiError(401, "Invalid password", ["password"]);
        }

        const { accessToken, refreshToken } = await generateAccessandRefreshTokens(user._id);

        const loggedInUser = await User.findById(user._id).select("-password -refreshToken");

        if (!loggedInUser) {
            throw new ApiError(404, "Failed to login", ["User not found"]);
        }

        const cookieOptions = {
            httpOnly: true,
            secure: true,
            sameSite: "none",
        }

        return res
            .status(200)
            .cookie("accessToken", accessToken, {...cookieOptions, maxAge: 15 * 60 * 1000 }) // 15mins only
            .cookie("refreshToken", refreshToken, {...cookieOptions,             maxAge: 7 * 24 * 60 * 60 * 1000 }) // 7 days
            .header("Authorization", `Bearer ${accessToken}`)
            .json({
                token: accessToken,
                user: {
                    _id: loggedInUser._id,
                    name: loggedInUser.username,
                    email: loggedInUser.email,
                    role: loggedInUser.role,
                },
            });

    } catch (error) {
        if (error instanceof ApiError) throw error;
        throw new ApiError(500, "Internal Server Error", ["Failed to login user", error?.message || ""]);
    }
}

const logoutUser = async (req, res) => {
    try {
        await User.findByIdAndUpdate(req.user._id, {
            $unset: { refreshToken: "" },
        });

        const cookieOptions = {
            httpOnly: true,
            secure: true,
            sameSite: "none",
        }

        return res.status(200)
            .cookie("accessToken", "", { cookieOptions })
            .cookie("refreshToken", "", { cookieOptions })
            .json(
                new ApiResponse(200, "User logged out successfully")
            )

    } catch (error) {
        throw new ApiError(500, "Internal Server Error", ["Failed to logout user", error?.message || ""]);
    }
}

const getCurrentUser = async (req, res) => {
    try {
        return res.status(200).json(
            new ApiResponse(200, "Current user fetched successfully", { user: req.user })
        )
    } catch (error) {
        throw new ApiError(500, "Internal Server Error", ["Failed to get current user", error?.message || ""]);
    }
}

//whenever token expires and server return 401 req. invalid token, then from frontend's side it calls this function silently to refresh the access token using the refresh token stored in the cookie or local storage. If the refresh token is valid, it will return a new access token and refresh token, otherwise it will return an error and the user will have to login again.
const refreshAccessToken = async (req, res) => {
    try {
        const incomingRefreshToken =
            req.cookies?.refreshToken ||
            req.body?.refreshToken ||
            req.headers?.authorization?.replace("Bearer ", "");

        if (!incomingRefreshToken) {
            throw new ApiError(401, "Unauthorized: No refresh token provided");
        }


        const decodedToken = Jwt.verify(incomingRefreshToken, process.env.REFRESH_TOKEN_SECRET);

        const user = await User.findById(decodedToken?._id).select("+refreshToken");

        if (!user) {
            throw new ApiError(401, "Unauthorized: Invalid refresh token");
        }

        // Reuse detection: invalidate stored token if mismatch occurs
        if (incomingRefreshToken !== user.refreshToken) {
            user.refreshToken = undefined;
            await user.save(); //{ validateBeforeSave: false } adding it later if saving cause any error.

            throw new ApiError(401, "Unauthorized: Refresh token reuse detected");
        }

        const { accessToken, refreshToken } = await generateAccessandRefreshTokens(user._id);

        // const isProduction = process.env.NODE_ENV === "production";
        const cookieOptions = {
            httpOnly: true,
            secure: true,
            sameSite: "none",
        };

        return res
            .status(200)
            .cookie("accessToken", accessToken, { ...cookieOptions, maxAge: 15 * 60 * 1000 }) // 15mins only
            .cookie("refreshToken", refreshToken, { ...cookieOptions, maxAge: 7 * 24 * 60 * 60 * 1000 }) // 7 days
            .json(new ApiResponse(200, "Access token refreshed successfully", {}));
    } catch (error) {
        if (error instanceof ApiError) throw error;
        throw new ApiError(401, error?.message || "Invalid or expired refresh token");
    }

}

const resetPassword = async (req, res) => {
    try {
        const { email, newPassword, oldPassword } = req.body;

        if ([email, newPassword, oldPassword].some(field => field?.trim() === "")) {
            throw new ApiError(400, "All fields are required", ["email", "newPassword", "oldPassword"]);
        }

        const user = await User.findOne({ email }).select("+password");

        if (!user) {
            throw new ApiError(404, "User not found", ["email"]);
        }

        const isOldPasswordCorrect = await user.isPasswordCorrect(oldPassword);

        if (!isOldPasswordCorrect) {
            throw new ApiError(401, "Invalid old password", ["oldPassword"]);
        }

        user.password = newPassword;
        await user.save();

        return res.status(200).json(
            new ApiResponse(200, "Password reset successfully")
        );

    } catch (error) {
        throw new ApiError(500, "Internal Server Error", ["Failed to reset password", error?.message || ""]);
    }
}

const deleteUserAccount = async (req, res) => {
    try {
        const userId = req.user?._id;

        if (!userId) {
            throw new ApiError(400, "User ID is required", ["userId"]);
        }

        const accountDeleted = await User.findByIdAndDelete(userId);

        if (!accountDeleted) {
            throw new ApiError(500, "Failed to delete user account", ["userId"]);
        }

        return res.status(200).json(
            new ApiResponse(200, "User account deleted successfully", {})
        )
    } catch (error) {
        throw new ApiError(500, "Internal Server Error", ["Failed to delete user account", error?.message || ""]);
    }
}       


export {
    registerUser,
    loginUser,
    logoutUser,
    refreshAccessToken,
    resetPassword,
    deleteUserAccount,
    getCurrentUser,
};