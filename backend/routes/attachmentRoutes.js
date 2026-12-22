const router = require("express").Router();
const auth = require("../middleware/auth");
const c = require("../controllers/attachmentController");
const { restore } = require("../utils/requestContext");

router.use(auth);
// restore: multer reads the upload as a stream, which drops the activity log context
router.post("/", c.receiveFile, restore, c.upload);
router.get("/:id", c.download);

module.exports = router;
