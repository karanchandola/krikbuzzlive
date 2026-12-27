import { User } from "../models/user.model.js";
import Jwt from "jsonwebtoken"
import ApiError from "../utils/ApiError.js";


export const verifyJWT = async (req, res, next) => {
    try {
        const token = req.cookies?.accessToken || req.headers?.authorization?.replace("Bearer ", "");

        if (!token) {
            return res.status(401).json({
                success: false,
                code: "ACCESS_TOKEN_MISSING",
                message: "Access token is missing",
            });
        }

        const decodedToken = Jwt.verify(token, process.env.ACCESS_TOKEN_SECRET);

        const user = await User.findById(decodedToken?._id).select("-password -refreshToken");

        if (!user) {
            throw new ApiError(401, "Unauthorized: User not found");
        }
        req.user = user; // attach the user object to the request for further use in the route handlers
        next();
    } catch (error) {
        if (error?.name === "TokenExpiredError") {
            return res.status(401).json({
                success: false,
                code: "ACCESS_TOKEN_EXPIRED",
                message: "Access token expired",
            });
        }

        console.error("Error verifying access token:", error?.name || error);
        throw new ApiError(401, "Unauthorized", ["Invalid or expired token", error?.message || ""]);
    }
}

export const requireAdmin = (req, res, next) => {
    if (req.user?.role !== "admin") {
        return res.status(403).json({
            success: false,
            message: "Admin access required",
        });
    }
    return next();
};