const express = require("express");
const auth = require("../middleware/auth");
const c = require("../controllers/voiceController");

const router = express.Router();

router.use(auth);
router.post("/transcribe", express.raw({ type: ["audio/*", "application/octet-stream"], limit: "20mb" }), c.transcribe);
router.post("/parse", c.parse);

module.exports = router;
