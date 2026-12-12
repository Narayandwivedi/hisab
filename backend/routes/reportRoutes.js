const router = require("express").Router();
const auth = require("../middleware/auth");
const c = require("../controllers/reportController");
const activity = require("../controllers/activityController");

router.use(auth);
router.get("/summary", c.summary);
router.get("/activity", activity.getActivity);
router.get("/activity/:type/:id", activity.getActivityEntry);
router.get("/party/:id", c.partyLedger);
router.get("/account/:id", c.accountLedger);

module.exports = router;
