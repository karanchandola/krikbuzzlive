import { Router } from "express";
import { deleteUserAccount, getCurrentUser, loginUser, logoutUser, refreshAccessToken, registerUser, resetPassword } from "../controllers/user.controller.js";
import { verifyJWT } from "../middlewares/auth.middleware.js";


const router = Router();

// public routes
router.route("/signup").post(
    registerUser,
)

router.route("/login").post(
    loginUser,
)

router.route("/reset-password").post(
    resetPassword,
);

router.route("/refresh-token").post(
    refreshAccessToken,
);

// protected routes

router.route("/current-user").get(
    verifyJWT,
    getCurrentUser,
)

router.route("/delete-account").delete(
    verifyJWT,
    deleteUserAccount,
)

router.route("/logout").post(
    verifyJWT,
    logoutUser,
)


export default router;