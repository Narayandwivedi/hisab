const router = require("express").Router();
const auth = require("../middleware/auth");
const c = require("../controllers/expenseController");

router.use(auth);
router.get("/", c.listTypes);
router.post("/", c.createType);
router.put("/:id", c.updateType);
router.delete("/:id", c.deleteType);

module.exports = router;
