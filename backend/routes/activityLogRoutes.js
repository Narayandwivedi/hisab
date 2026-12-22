const router = require("express").Router();
const auth = require("../middleware/auth");
const { handle } = require("../utils/helpers");
const c = require("../controllers/activityLogController");

router.use(auth);
// The hidden activity log (opened with Ctrl + Space)
router.get("/", handle(c.list));

module.exports = router;
