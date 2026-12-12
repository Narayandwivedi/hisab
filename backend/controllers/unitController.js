const Unit = require("../models/Unit");
const Item = require("../models/Item");
const { HttpError, isId, oid } = require("../utils/helpers");

// Starter units for a software / services business
const DEFAULT_UNITS = [
  ["API call", "One call to an API"],
  ["Credit", "Prepaid credit"],
  ["SMS", "One SMS"],
  ["Message", "One WhatsApp / chat message"],
  ["Licence", "One copy of a software"],
  ["User", "Per user / seat"],
  ["Month", "Monthly subscription"],
  ["Year", "Yearly subscription"],
  ["Hour", "Hour of work / support"],
  ["Project", "Whole project"],
  ["Job", "One piece of work, e.g. a vehicle fitness"],
  ["pcs", "Pieces"],
];

const ensureDefaultUnits = async (userId) => {
  if (await Unit.exists({ userId })) return;
  await Unit.insertMany(DEFAULT_UNITS.map(([name, description]) => ({ userId, name, description })), { ordered: false }).catch(() => {});
};

const clean = (body) => ({
  name: String(body.name || "").trim(),
  description: String(body.description || "").trim(),
});

const duplicate = (error) => {
  if (error?.code === 11000) throw new HttpError("A unit with this name already exists");
  throw error;
};

const findOwn = async (req) => {
  if (!isId(req.params.id)) throw new HttpError("Unit not found", 404);
  const unit = await Unit.findOne({ _id: req.params.id, userId: req.userId });
  if (!unit) throw new HttpError("Unit not found", 404);
  return unit;
};

// Units with how many items use each
const listUnits = async (req, res) => {
  await ensureDefaultUnits(req.userId);
  const [units, usage] = await Promise.all([
    Unit.find({ userId: req.userId }).collation({ locale: "en", strength: 2 }).sort({ name: 1 }).lean(),
    Item.aggregate([{ $match: { userId: oid(req.userId) } }, { $group: { _id: "$unit", count: { $sum: 1 } } }]),
  ]);
  const counts = new Map(usage.map((u) => [String(u._id).toLowerCase(), u.count]));
  res.json(units.map((u) => ({ ...u, itemCount: counts.get(u.name.toLowerCase()) || 0 })));
};

const createUnit = async (req, res) => {
  const data = clean(req.body);
  if (!data.name) throw new HttpError("Enter the unit name");
  const unit = await Unit.create({ ...data, userId: req.userId }).catch(duplicate);
  res.status(201).json(unit);
};

// Renaming a unit renames it on its items too (old bills keep the name they were made with)
const updateUnit = async (req, res) => {
  const unit = await findOwn(req);
  const data = clean(req.body);
  if (!data.name) throw new HttpError("Enter the unit name");
  const oldName = unit.name;
  Object.assign(unit, data);
  await unit.save().catch(duplicate);
  if (oldName !== unit.name) await Item.updateMany({ userId: req.userId, unit: oldName }, { $set: { unit: unit.name } });
  res.json(unit);
};

const deleteUnit = async (req, res) => {
  const unit = await findOwn(req);
  const used = await Item.countDocuments({ userId: req.userId, unit: unit.name });
  if (used) throw new HttpError(`${used} item${used > 1 ? "s use" : " uses"} this unit. Change ${used > 1 ? "them" : "it"} first.`);
  await unit.deleteOne();
  res.json({ message: "Unit deleted" });
};

module.exports = { listUnits, createUnit, updateUnit, deleteUnit, ensureDefaultUnits };
