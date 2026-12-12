const router = require("express").Router();
const auth = require("../middleware/auth");
const c = require("../controllers/masterController");

router.use(auth);
router.get("/", c.listParties);
router.get("/:id", c.getParty);
router.post("/", c.createParty);
router.put("/:id", c.updateParty);
router.delete("/:id", c.deleteParty);

module.exports = router;
