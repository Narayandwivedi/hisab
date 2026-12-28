const router = require("express").Router();
const auth = require("../middleware/auth");
const c = require("../controllers/leadController");

router.use(auth);
router.get("/purposes", c.listPurposes);
router.post("/purposes", c.createPurpose);
router.put("/purposes/:id", c.updatePurpose);
router.delete("/purposes/:id", c.deletePurpose);
router.post("/from-party/:partyId", c.opportunityFromParty);
router.get("/", c.listLeads);
router.post("/", c.createLead);
router.put("/:id", c.updateLead);
router.patch("/:id/status", c.setStatus);
router.delete("/:id", c.deleteLead);

module.exports = router;
