// Lead management: leads, what they came for (purpose types), converting them to customers,
// and keeping the ones that did not convert as opportunities for future business.
const Lead = require("../models/Lead");
const LeadPurpose = require("../models/LeadPurpose");
const Party = require("../models/Party");
const { HttpError, isId, oid, parseDate } = require("../utils/helpers");

const STATUSES = ["lead", "converted", "opportunity"];
const DEFAULT_PURPOSES = ["API Services", "Website Development", "Software / App", "Hosting & Domain", "Other"];

/* ---------- Purpose types ---------- */
const ensureDefaultPurposes = async (userId) => {
  if (await LeadPurpose.exists({ userId })) return;
  await LeadPurpose.insertMany(DEFAULT_PURPOSES.map((name) => ({ userId, name })), { ordered: false }).catch(() => {});
};

const duplicatePurpose = (error) => {
  if (error?.code === 11000) throw new HttpError("A purpose type with this name already exists");
  throw error;
};

const findPurpose = async (req) => {
  if (!isId(req.params.id)) throw new HttpError("Purpose type not found", 404);
  const purpose = await LeadPurpose.findOne({ _id: req.params.id, userId: req.userId });
  if (!purpose) throw new HttpError("Purpose type not found", 404);
  return purpose;
};

const purposeName = (body) => {
  const name = String(body.name || "").trim();
  if (!name) throw new HttpError("Enter the purpose type");
  return name;
};

// Purpose types with how many leads came for each
const listPurposes = async (req, res) => {
  await ensureDefaultPurposes(req.userId);
  const [purposes, usage] = await Promise.all([
    LeadPurpose.find({ userId: req.userId }).collation({ locale: "en", strength: 2 }).sort({ name: 1 }).lean(),
    Lead.aggregate([{ $match: { userId: oid(req.userId) } }, { $group: { _id: "$purpose", count: { $sum: 1 } } }]),
  ]);
  const map = new Map(usage.map((u) => [String(u._id), u.count]));
  res.json(purposes.map((p) => ({ ...p, leadCount: map.get(String(p._id)) || 0 })));
};

const createPurpose = async (req, res) => {
  const purpose = await LeadPurpose.create({ name: purposeName(req.body), userId: req.userId }).catch(duplicatePurpose);
  res.status(201).json(purpose);
};

const updatePurpose = async (req, res) => {
  const purpose = await findPurpose(req);
  purpose.name = purposeName(req.body);
  await purpose.save().catch(duplicatePurpose);
  res.json(purpose);
};

const deletePurpose = async (req, res) => {
  const purpose = await findPurpose(req);
  const used = await Lead.countDocuments({ userId: req.userId, purpose: purpose._id });
  if (used) throw new HttpError(`${used} lead${used > 1 ? "s" : ""} came for this purpose. Change ${used > 1 ? "their" : "its"} purpose first.`);
  await purpose.deleteOne();
  res.json({ message: "Purpose type deleted" });
};

/* ---------- Leads ---------- */
const findLead = async (req) => {
  if (!isId(req.params.id)) throw new HttpError("Lead not found", 404);
  const lead = await Lead.findOne({ _id: req.params.id, userId: req.userId });
  if (!lead) throw new HttpError("Lead not found", 404);
  return lead;
};

const readPurpose = async (userId, value) => {
  if (!value) return null;
  if (!isId(value)) throw new HttpError("Pick a valid purpose type");
  const purpose = await LeadPurpose.findOne({ _id: value, userId }).select("_id").lean();
  if (!purpose) throw new HttpError("Purpose type not found", 404);
  return purpose._id;
};

const readParty = async (userId, value) => {
  if (!value) return null;
  if (!isId(value)) throw new HttpError("Pick a valid customer");
  const party = await Party.findOne({ _id: value, userId }).select("_id").lean();
  if (!party) throw new HttpError("Customer not found", 404);
  return party._id;
};

const optionalDate = (value) => (value ? parseDate(value) : null);

const readBody = async (req) => {
  const b = req.body;
  const name = String(b.name || "").trim();
  if (!name) throw new HttpError("Enter the lead's name");
  const mobile = String(b.mobile || "").trim();
  if (mobile && !/^[\d+ ]{6,15}$/.test(mobile)) throw new HttpError("Enter a valid mobile number");
  const email = String(b.email || "").trim();
  if (email && !/^\S+@\S+\.\S+$/.test(email)) throw new HttpError("Enter a valid email");
  return {
    name,
    company: String(b.company || "").trim(),
    mobile,
    email,
    city: String(b.city || "").trim(),
    purpose: await readPurpose(req.userId, b.purpose),
    notes: String(b.notes || "").trim(),
    leadDate: parseDate(b.leadDate),
    followUpDate: optionalDate(b.followUpDate),
  };
};

const populate = (query) => query.populate("purpose", "name").populate("party", "name");

// All leads (the page splits them by status and filters by purpose), newest first
const listLeads = async (req, res) => {
  const filter = { userId: req.userId };
  if (STATUSES.includes(req.query.status)) filter.status = req.query.status;
  if (isId(req.query.purpose)) filter.purpose = req.query.purpose;
  res.json(await populate(Lead.find(filter)).sort({ leadDate: -1, createdAt: -1 }).lean());
};

const createLead = async (req, res) => {
  const status = STATUSES.includes(req.body.status) ? req.body.status : "lead";
  const lead = await Lead.create({ ...(await readBody(req)), status, userId: req.userId });
  res.status(201).json(await populate(Lead.findById(lead._id)).lean());
};

const updateLead = async (req, res) => {
  const lead = await findLead(req);
  Object.assign(lead, await readBody(req));
  await lead.save();
  res.json(await populate(Lead.findById(lead._id)).lean());
};

/**
 * PATCH /api/leads/:id/status  { status, party?, followUpDate?, note? }
 * converted: needs the customer (party) it became. opportunity: optional follow-up date.
 * The note, if any, is added to the lead's notes with the date.
 */
const setStatus = async (req, res) => {
  const lead = await findLead(req);
  const status = req.body.status;
  if (!STATUSES.includes(status)) throw new HttpError("Unknown status");
  if (status === "converted") {
    const party = (await readParty(req.userId, req.body.party)) || lead.party;
    if (!party) throw new HttpError("Choose the customer this lead became");
    lead.party = party;
  }
  if (req.body.followUpDate !== undefined) lead.followUpDate = optionalDate(req.body.followUpDate);
  const note = String(req.body.note || "").trim();
  if (note) {
    const day = new Date().toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });
    lead.notes = [lead.notes, `${day}: ${note}`].filter(Boolean).join("\n");
  }
  lead.status = status;
  lead.statusDate = new Date();
  await lead.save();
  res.json(await populate(Lead.findById(lead._id)).lean());
};

const deleteLead = async (req, res) => {
  const lead = await findLead(req);
  await lead.deleteOne();
  res.json({ message: "Lead deleted" });
};

// POST /api/leads/from-party/:partyId { purpose?, note?, followUpDate? }
// A customer you are not doing business with now, kept as an opportunity for later
const opportunityFromParty = async (req, res) => {
  if (!isId(req.params.partyId)) throw new HttpError("Party not found", 404);
  const party = await Party.findOne({ _id: req.params.partyId, userId: req.userId }).lean();
  if (!party) throw new HttpError("Party not found", 404);
  const open = await Lead.findOne({ userId: req.userId, party: party._id, status: "opportunity" }).select("_id").lean();
  if (open) throw new HttpError(`${party.name} is already in Opportunities`);
  const lead = await Lead.create({
    userId: req.userId,
    name: party.name,
    mobile: party.mobile || "",
    email: party.email || "",
    city: party.city || "",
    purpose: await readPurpose(req.userId, req.body.purpose),
    notes: String(req.body.note || "").trim(),
    followUpDate: optionalDate(req.body.followUpDate),
    status: "opportunity",
    party: party._id,
  });
  res.status(201).json(await populate(Lead.findById(lead._id)).lean());
};

module.exports = {
  listPurposes, createPurpose, updatePurpose, deletePurpose,
  listLeads, createLead, updateLead, setStatus, deleteLead, opportunityFromParty,
};
