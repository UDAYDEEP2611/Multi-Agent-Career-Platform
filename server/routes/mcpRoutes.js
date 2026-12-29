const express = require("express");
const router = express.Router();

const requireAuth = require("../middleware/authMiddleware");
const { requireUnlocked } = require("../controllers/accountController");
const { getAccess, createToken, revokeToken, testToken } = require("../controllers/mcpController");

router.use(requireAuth);
// A locked page: the password and PIN open it (accountController)
router.use(requireUnlocked);

router.get("/", getAccess);
router.post("/tokens", createToken);
router.post("/tokens/test", testToken);
router.delete("/tokens/:id", revokeToken);

module.exports = router;
