const express = require("express");
const router = express.Router();

const requireAuth = require("../middleware/authMiddleware");
const { getAccess, createToken, revokeToken, testToken } = require("../controllers/mcpController");

router.use(requireAuth);

router.get("/", getAccess);
router.post("/tokens", createToken);
router.post("/tokens/test", testToken);
router.delete("/tokens/:id", revokeToken);

module.exports = router;
