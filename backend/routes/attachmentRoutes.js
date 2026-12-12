const router = require("express").Router();
const auth = require("../middleware/auth");
const c = require("../controllers/attachmentController");

router.use(auth);
router.post("/", c.receiveFile, c.upload);
router.get("/:id", c.download);

module.exports = router;
