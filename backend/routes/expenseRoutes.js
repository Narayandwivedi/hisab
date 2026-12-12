const router = require("express").Router();
const auth = require("../middleware/auth");
const c = require("../controllers/expenseController");

router.use(auth);
router.get("/", c.listExpenses);
router.post("/", c.createExpense);
router.put("/:id", c.updateExpense);
router.delete("/:id", c.deleteExpense);

module.exports = router;
