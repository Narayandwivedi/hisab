const router = require("express").Router();
const auth = require("../middleware/auth");
const { sale: c } = require("../controllers/voucherController");

router.use(auth);
router.get("/", c.list);
router.get("/next-number", c.nextNo);
router.get("/:id/invoice-pdf", c.invoicePdf);
router.get("/:id", c.getOne);
router.post("/", c.create);
router.put("/:id", c.update);
router.delete("/:id", c.remove);

module.exports = router;
