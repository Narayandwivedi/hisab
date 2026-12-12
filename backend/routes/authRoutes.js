const router = require("express").Router();
const auth = require("../middleware/auth");
const c = require("../controllers/authController");

router.post("/register", c.register);
router.post("/login", c.login);
router.post("/logout", c.logout);
router.get("/current", auth, c.current);
router.patch("/current", auth, c.updateProfile);

module.exports = router;
