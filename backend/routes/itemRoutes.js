const router = require("express").Router();
const auth = require("../middleware/auth");
const c = require("../controllers/masterController");

router.use(auth);
router.get("/", c.listItems);
router.post("/", c.createItem);
router.put("/:id", c.updateItem);
router.delete("/:id", c.deleteItem);

module.exports = router;
