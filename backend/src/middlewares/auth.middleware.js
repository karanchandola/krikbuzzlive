import { User } from "../models/user.model.js";
import Jwt from "jsonwebtoken"
import ApiError from "../utils/ApiError.js";


export const verifyJWT = async (req, res, next) => {
    try {
        const token = req.cookies?.accessToken || req.headers?.authorization?.replace("Bearer ", "");
        
        if (!token) {
            throw new ApiError(401, "Unauthorized: No token provided");
        }

        const decodedToken = Jwt.verify(token, process.env.ACCESS_TOKEN_SECRET);

        const user = await User.findById(decodedToken?._id).select("-password -refreshToken");

        if (!user) {
            throw new ApiError(401, "Unauthorized: User not found");
        }
        req.user = user; // attach the user object to the request for further use in the route handlers
        next();
    } catch (error) {
        console.error("Error in verifyJWT middleware:", error);
        throw new ApiError(401, "Unauthorized", ["Invalid or expired token", error?.message || ""]);
    }
}