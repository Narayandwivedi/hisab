const ExpenseType = require("../models/ExpenseType");
const Expense = require("../models/Expense");
const Account = require("../models/Account");
const Item = require("../models/Item");
const { HttpError, toNumber, round2, isId, oid, nextNumber, parseDate, dateRange } = require("../utils/helpers");
const { FILE_SELECT, readAttachments, idsOf, dropUnused } = require("../utils/attachments");

/* ---------- Expense types ---------- */
const DEFAULT_TYPES = [
  ["Hosting & Servers", "VPS, cloud, AWS, Hostinger ... for our own products"],
  ["Domains", "Domain names for our business and products"],
  ["Software & Subscriptions", "Tools we pay for: GitHub, Figma, Google Workspace ..."],
  ["Salaries", "Staff and freelancer pay"],
  ["Marketing & Ads", "Google / Facebook ads, promotion"],
  ["Office Rent", ""],
  ["Internet & Phone", ""],
  ["Electricity", ""],
  ["Travel", ""],
  ["Bank Charges", "Fees, payment gateway charges"],
  ["Other", ""],
];

const ensureDefaultExpenseTypes = async (userId) => {
  if (await ExpenseType.exists({ userId })) return;
  await ExpenseType.insertMany(DEFAULT_TYPES.map(([name, description]) => ({ userId, name, description })), { ordered: false }).catch(() => {});
};

const duplicateType = (error) => {
  if (error?.code === 11000) throw new HttpError("An expense type with this name already exists");
  throw error;
};

const findType = async (req) => {
  if (!isId(req.params.id)) throw new HttpError("Expense type not found", 404);
  const type = await ExpenseType.findOne({ _id: req.params.id, userId: req.userId });
  if (!type) throw new HttpError("Expense type not found", 404);
  return type;
};

const cleanType = (body) => {
  const data = { name: String(body.name || "").trim(), description: String(body.description || "").trim() };
  if (!data.name) throw new HttpError("Enter the expense type name");
  return data;
};

// Types with how many entries and how much was spent under each
const listTypes = async (req, res) => {
  await ensureDefaultExpenseTypes(req.userId);
  const [types, usage] = await Promise.all([
    ExpenseType.find({ userId: req.userId }).collation({ locale: "en", strength: 2 }).sort({ name: 1 }).lean(),
    Expense.aggregate([{ $match: { userId: oid(req.userId) } }, { $group: { _id: "$expenseType", count: { $sum: 1 }, total: { $sum: "$totalAmount" } } }]),
  ]);
  const map = new Map(usage.map((u) => [String(u._id), u]));
  res.json(types.map((t) => ({ ...t, entryCount: map.get(String(t._id))?.count || 0, totalSpent: round2(map.get(String(t._id))?.total) })));
};

const createType = async (req, res) => {
  const type = await ExpenseType.create({ ...cleanType(req.body), userId: req.userId }).catch(duplicateType);
  res.status(201).json(type);
};

const updateType = async (req, res) => {
  const type = await findType(req);
  Object.assign(type, cleanType(req.body));
  await type.save().catch(duplicateType);
  res.json(type);
};

const deleteType = async (req, res) => {
  const type = await findType(req);
  const used = await Expense.countDocuments({ userId: req.userId, expenseType: type._id });
  if (used) throw new HttpError(`${used} expense${used > 1 ? "s are" : " is"} under this type. Move or delete ${used > 1 ? "them" : "it"} first.`);
  await type.deleteOne();
  res.json({ message: "Expense type deleted" });
};

/* ---------- Expenses ---------- */
const readBody = async (req) => {
  const amount = round2(toNumber(req.body.amount, NaN));
  if (!(amount > 0)) throw new HttpError("Enter the amount");
  const taxRate = Math.min(100, Math.max(0, toNumber(req.body.taxRate)));
  const taxAmount = round2((amount * taxRate) / 100);

  if (!isId(req.body.expenseType)) throw new HttpError("Select the expense type");
  const type = await ExpenseType.findOne({ _id: req.body.expenseType, userId: req.userId }).select("_id").lean();
  if (!type) throw new HttpError("Expense type not found", 404);

  if (!isId(req.body.account)) throw new HttpError("Select the cash / bank account it was paid from");
  const account = await Account.findOne({ _id: req.body.account, userId: req.userId }).select("_id").lean();
  if (!account) throw new HttpError("Account not found", 404);

  let item = null;
  if (isId(req.body.item)) {
    const found = await Item.findOne({ _id: req.body.item, userId: req.userId }).select("_id").lean();
    if (!found) throw new HttpError("Product not found", 404);
    item = found._id;
  }

  return {
    expenseDate: parseDate(req.body.date),
    expenseType: type._id,
    amount,
    taxRate,
    taxAmount,
    totalAmount: round2(amount + taxAmount),
    account: account._id,
    item,
    paidTo: String(req.body.paidTo || "").trim(),
    reference: String(req.body.reference || "").trim(),
    notes: String(req.body.notes || "").trim(),
    ...(await readAttachments("expense", req.userId, req.body)),
  };
};

const findExpense = async (req) => {
  if (!isId(req.params.id)) throw new HttpError("Expense not found", 404);
  const expense = await Expense.findOne({ _id: req.params.id, userId: req.userId });
  if (!expense) throw new HttpError("Expense not found", 404);
  return expense;
};

const listExpenses = async (req, res) => {
  const filter = { userId: req.userId, ...dateRange(req.query, "expenseDate") };
  for (const field of ["expenseType", "account", "item"]) if (isId(req.query[field])) filter[field] = req.query[field];
  const rows = await Expense.find(filter)
    .populate("expenseType", "name")
    .populate("account", "name type")
    .populate("item", "name")
    .populate("screenshot", FILE_SELECT)
    .populate("invoiceFile", FILE_SELECT)
    .sort({ expenseDate: -1, expenseNumber: -1 })
    .lean();
  res.json(rows);
};

const createExpense = async (req, res) => {
  const data = await readBody(req);
  const expense = await Expense.create({ ...data, userId: req.userId, expenseNumber: await nextNumber(Expense, req.userId, "expenseNumber") });
  res.status(201).json(expense);
};

const updateExpense = async (req, res) => {
  const expense = await findExpense(req);
  const before = idsOf("expense", expense);
  Object.assign(expense, await readBody(req));
  await expense.save();
  await dropUnused(req.userId, before, idsOf("expense", expense));
  res.json(expense);
};

const deleteExpense = async (req, res) => {
  const expense = await findExpense(req);
  await expense.deleteOne();
  await dropUnused(req.userId, idsOf("expense", expense));
  res.json({ message: "Expense deleted" });
};

module.exports = {
  ensureDefaultExpenseTypes,
  listTypes, createType, updateType, deleteType,
  listExpenses, createExpense, updateExpense, deleteExpense,
};
