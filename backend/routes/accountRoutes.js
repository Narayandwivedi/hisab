const router = require("express").Router();
const auth = require("../middleware/auth");
const c = require("../controllers/masterController");

router.use(auth);
router.get("/", c.listAccounts);
router.post("/transfers", c.createTransfer);
router.delete("/transfers/:id", c.deleteTransfer);
router.post("/", c.createAccount);
router.put("/:id", c.updateAccount);
router.delete("/:id", c.deleteAccount);

module.exports = router;
