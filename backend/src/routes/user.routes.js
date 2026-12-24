import { Router } from "express";
import { deleteUserAccount, loginUser, logoutUser, refreshAccessToken, registerUser, resetPassword } from "../controllers/user.controller";
import { verifyJWT } from "../middlewares/auth.middleware";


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

router.route("/refresh-token").get(
    refreshAccessToken,
)

// protected routes

router.route("/delete-account").delete(
    verifyJWT,
    deleteUserAccount,
)

router.route("/logout").post(
    verifyJWT,
    logoutUser,
)


export default router;