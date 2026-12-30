const express = require("express");
const router = express.Router();

const requireAuth = require("../middleware/authMiddleware");
const { meterUdovra } = require("../services/billing/udovraUsage");
const { getStatus, sendMessage } = require("../controllers/resumeChatController");

router.use(requireAuth);

router.get("/status", getStatus);
router.post("/:designId", meterUdovra, sendMessage);

module.exports = router;
