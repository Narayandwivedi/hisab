// Shared document links: no sign-in, the random token in the link is the key
const router = require("express").Router();
const c = require("../controllers/documentController");

router.get("/:token", c.shared);

module.exports = router;
