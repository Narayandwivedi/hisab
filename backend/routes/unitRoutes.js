const router = require("express").Router();
const auth = require("../middleware/auth");
const c = require("../controllers/unitController");

router.use(auth);
router.get("/", c.listUnits);
router.post("/", c.createUnit);
router.put("/:id", c.updateUnit);
router.delete("/:id", c.deleteUnit);

module.exports = router;
