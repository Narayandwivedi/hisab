const router = require("express").Router();
const auth = require("../middleware/auth");
const c = require("../controllers/noteController");

router.use(auth);
router.get("/", c.listNotes);
router.post("/", c.createNote);
router.put("/:id", c.updateNote);
router.delete("/:id", c.deleteNote);

module.exports = router;
