const router = require("express").Router();
const auth = require("../middleware/auth");
const c = require("../controllers/quotationController");

router.use(auth);
router.get("/", c.list);
router.get("/next-number", c.nextNo);
router.get("/businesses", c.businesses);
router.post("/preview", c.preview);
router.get("/:id/pdf", c.pdf);
router.get("/:id", c.getOne);
router.post("/", c.create);
router.put("/:id", c.update);
router.patch("/:id/status", c.updateStatus);
router.post("/:id/convert", c.convert);
router.delete("/:id", c.remove);

module.exports = router;
