const router = require("express").Router();
const auth = require("../middleware/auth");
const c = require("../controllers/documentController");

router.use(auth);
router.get("/", c.list);
router.get("/types", c.listTypes);
router.post("/types", c.addType);
router.delete("/types/:id", c.removeType);
router.post("/", c.receiveFiles, c.upload);
router.get("/:id/file", c.file);
router.post("/:id/share", c.share);
router.delete("/:id/share", c.unshare);
router.put("/:id", c.update);
router.delete("/:id", c.remove);

module.exports = router;
