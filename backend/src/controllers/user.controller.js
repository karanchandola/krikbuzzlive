import { User } from "../models/user.model";
import ApiError from "../utils/ApiError"
import { ApiResponse } from "../utils/ApiResponse";

const registerUser = async (req, res) => {
    try {
        const { username, email, password } = req.body;

        if ([email, password].some(field => field?.trim() === "")) {
            throw new ApiError(400, "All fields are required", ["email", "username", "password"]);
        }

        const userExists = await User.findOne({
            $or: [{ username }, { email }]
        });

        if (userExists) {
            throw new ApiError(409, "User already exists", ["username", "email"]);
        }

        const newUser = await User.create({
            username: username.toLowerCase().trim(),
            email,
            password,
        }) //here we are not provding role because by default it will be fan, and our admin will create other admin and moderator accounts, it will not be created from here to protect the admin and moderator accounts from being created by anyone.

        if (!newUser) {
            throw new ApiError(500, "Failed to register user", ["User creation failed"]);
        }

        const userCreated = await User.findById(newUser._id).select("-password -refreshToken");

        // return res.status(201).json({
        //     status: "success",
        //     message: "User registered successfully",
        //     data: userCreated,
        // }) // this is manual way of sending response and we have to send so much responses so we will use ApiResponse util.

        return res.status(201).json(
            new ApiResponse(201, "User registered successfully", userCreated)
        )

    } catch (error) {
        throw new ApiError(500, "Internal Server Error", ["Failed to register user", error?.message || ""]);
    }
}


export { 
    registerUser 
};