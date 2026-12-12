const Sale = require("../models/Sale");
const Purchase = require("../models/Purchase");
const Receipt = require("../models/Receipt");
const Payment = require("../models/Payment");
const Expense = require("../models/Expense");
const { HttpError, toNumber, round2, isId, oid } = require("../utils/helpers");

// "2026-10-01" → start or end of that day; today when missing
const dayBoundary = (value, endOfDay) => {
  const parsed = value ? new Date(value) : new Date();
  const date = Number.isNaN(parsed.getTime()) ? new Date() : parsed;
  if (endOfDay) date.setHours(23, 59, 59, 999);
  else date.setHours(0, 0, 0, 0);
  return date;
};

const join = (parts) => parts.filter(Boolean).join(" · ");
const money = (value) => `₹${toNumber(value).toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
const qty = (value) => toNumber(value).toLocaleString("en-IN", { maximumFractionDigits: 4 });
const linesText = (lines) => (lines || []).map((l) => `${qty(l.quantity)}${l.unit ? ` ${l.unit}` : ""} ${l.itemName}`).join(", ");
const dueText = (total, settled) => {
  const due = round2(toNumber(total) - toNumber(settled));
  if (due < 0) return `Paid, ${money(-due)} advance`;
  if (due === 0) return "Paid";
  return toNumber(settled) > 0 ? `${money(due)} due` : "Credit";
};

// Money received against each sale / paid against each purchase: { billId: amount }.
// `bills` are the sale / purchase docs: what came with the bill (paidAmount) plus later entries against it.
const settledBy = async (Model, userId, field, bills) => {
  if (!bills.length) return new Map();
  const rows = await Model.aggregate([
    { $match: { userId: oid(userId), [field]: { $in: bills.map((b) => b._id) } } },
    { $group: { _id: `$${field}`, total: { $sum: "$amount" } } },
  ]);
  const later = new Map(rows.map((r) => [String(r._id), r.total]));
  return new Map(bills.map((b) => [String(b._id), round2(toNumber(b.paidAmount) + toNumber(later.get(String(b._id))))]));
};

const base = (type, doc, date) => ({ id: doc._id, type, date: date || doc.createdAt, createdAt: doc.createdAt, updatedAt: doc.updatedAt });

/**
 * GET /api/reports/activity?from=&to= : every entry made in the period, newest first.
 * Each item: { id, type, date, createdAt, title, detail, amount } and the page groups them by day.
 */
const getActivity = async (req, res) => {
  const { userId } = req;
  const from = dayBoundary(req.query.from, false);
  const to = dayBoundary(req.query.to || req.query.from, true);
  const within = (field) => ({ userId, [field]: { $gte: from, $lte: to } });

  const [sales, purchases, receipts, payments, expenses] = await Promise.all([
    Sale.find(within("saleDate")).populate("party", "name").lean(),
    Purchase.find(within("purchaseDate")).populate("party", "name").populate("fromSale", "invoiceNo").lean(),
    Receipt.find(within("receiptDate")).populate("party", "name").populate("account", "name").populate("sale", "invoiceNo").lean(),
    Payment.find(within("paymentDate")).populate("party", "name").populate("account", "name").populate("purchase", "purchaseNumber").lean(),
    Expense.find(within("expenseDate")).populate("expenseType", "name").populate("account", "name").populate("item", "name").lean(),
  ]);
  const [received, paid] = await Promise.all([
    settledBy(Receipt, userId, "sale", sales),
    settledBy(Payment, userId, "purchase", purchases),
  ]);

  const items = [
    ...sales.map((v) => ({
      ...base("sale", v, v.saleDate),
      title: v.party?.name || "Sale",
      detail: join([`#${v.serialNo} · ${v.invoiceNo}`, linesText(v.items), dueText(v.totalAmount, received.get(String(v._id)))]),
      amount: toNumber(v.totalAmount),
    })),
    ...purchases.map((v) => ({
      ...base("purchase", v, v.purchaseDate),
      title: v.party?.name || "Purchase",
      detail: join([
        `PUR-${v.purchaseNumber}`,
        v.fromSale ? `From ${v.fromSale.invoiceNo}` : "",
        linesText(v.items),
        v.supplierInvoice ? `Bill ${v.supplierInvoice}` : "",
        dueText(v.totalAmount, paid.get(String(v._id))),
      ]),
      amount: toNumber(v.totalAmount),
    })),
    ...receipts.map((v) => ({
      ...base("receipt", v, v.receiptDate),
      title: v.party?.name || "Money received",
      detail: join([`REC-${v.receiptNumber}`, v.account?.name, v.sale ? `Against ${v.sale.invoiceNo}` : "", v.notes]),
      amount: toNumber(v.amount),
    })),
    ...payments.map((v) => ({
      ...base("payment", v, v.paymentDate),
      title: v.party?.name || "Money paid",
      detail: join([`PAY-${v.paymentNumber}`, v.account?.name, v.purchase ? `Against PUR-${v.purchase.purchaseNumber}` : "", v.notes]),
      amount: toNumber(v.amount),
    })),
    ...expenses.map((v) => ({
      ...base("expense", v, v.expenseDate),
      title: v.expenseType?.name || "Expense",
      detail: join([`EXP-${v.expenseNumber}`, v.paidTo, v.item?.name ? `For ${v.item.name}` : "", v.account?.name, v.notes]),
      amount: toNumber(v.totalAmount),
    })),
  ].sort((a, b) => (new Date(b.date) - new Date(a.date)) || (new Date(b.createdAt) - new Date(a.createdAt)));

  const sum = (list, field) => round2(list.reduce((total, doc) => total + toNumber(doc[field]), 0));
  res.json({
    from,
    to,
    totals: {
      sales: sum(sales, "totalAmount"),
      purchases: sum(purchases, "totalAmount"),
      received: sum(receipts, "amount"),
      paid: sum(payments, "amount"),
      expenses: sum(expenses, "totalAmount"),
    },
    items,
  });
};

// A detail row: kind "date" and "money" are formatted by the page
const field = (label, value, kind) => ({ label, value, ...(kind ? { kind } : {}) });
const clean = (fields) => fields.filter((row) => row.value !== undefined && row.value !== null && row.value !== "" && row.value !== 0);
const lineRows = (lines) => (lines || [])
  .map((l) => `${qty(l.quantity)}${l.unit ? ` ${l.unit}` : ""} ${l.itemName} @ ${money(l.rate)}${l.taxRate ? ` + ${qty(l.taxRate)}% GST` : ""} = ${money(l.total)}`)
  .join("\n");

/**
 * GET /api/reports/activity/:type/:id → { type, id, title, fields, record, editable, lockedHint }
 * record is the entry as its own page lists it, so that page's edit form can open on it.
 */
const getActivityEntry = async (req, res) => {
  const { type, id } = req.params;
  if (!isId(id)) throw new HttpError("Invalid entry id", 400);
  const { userId } = req;
  const filter = { _id: id, userId };
  const notFound = () => { throw new HttpError("This entry no longer exists", 404); };

  let title = "";
  let fields = [];
  let record = null;
  let editable = true;
  let lockedHint = "";

  if (type === "sale" || type === "purchase") {
    const isSale = type === "sale";
    const Model = isSale ? Sale : Purchase;
    const query = Model.findOne(filter).populate("party", "name").populate("account", "name");
    if (!isSale) query.populate("fromSale", "invoiceNo");
    const v = await query.lean();
    if (!v) notFound();
    record = v;
    const settled = (await settledBy(isSale ? Receipt : Payment, userId, isSale ? "sale" : "purchase", [v])).get(String(v._id)) || 0;
    if (!isSale && v.fromSale) {
      editable = false;
      lockedHint = `Made by commission sale ${v.fromSale.invoiceNo}: change it from that sale`;
    }
    title = v.party?.name || (isSale ? "Sale" : "Purchase");
    fields = [
      field(isSale ? "Invoice No" : "Purchase No", isSale ? v.invoiceNo : `PUR-${v.purchaseNumber}`),
      field("Sale Serial No", isSale ? v.serialNo : ""),
      field("Supplier bill", v.supplierInvoice),
      field("Date", isSale ? v.saleDate : v.purchaseDate, "date"),
      field(isSale ? "Customer" : "Supplier", v.party?.name),
      field("Items", lineRows(v.items)),
      field("Subtotal", toNumber(v.subtotal), "money"),
      field("GST", toNumber(v.taxAmount), "money"),
      field("Total", toNumber(v.totalAmount), "money"),
      field(isSale ? "Received with sale" : "Paid with purchase", toNumber(v.paidAmount), "money"),
      field(isSale ? "Received in" : "Paid from", toNumber(v.paidAmount) > 0 ? v.account?.name : ""),
      field(isSale ? "Received in all" : "Paid in all", settled, "money"),
      field("Balance", Math.max(0, round2(toNumber(v.totalAmount) - settled)), "money"),
      field("Advance", Math.max(0, round2(settled - toNumber(v.totalAmount))), "money"),
      field("Notes", v.notes),
    ];
  } else if (type === "receipt" || type === "payment") {
    const isReceipt = type === "receipt";
    const Model = isReceipt ? Receipt : Payment;
    const v = await Model.findOne(filter)
      .populate("party", "name")
      .populate("account", "name type")
      .populate(isReceipt ? "sale" : "purchase", isReceipt ? "invoiceNo" : "purchaseNumber")
      .lean();
    if (!v) notFound();
    record = v;
    title = v.party?.name || (isReceipt ? "Money received" : "Money paid");
    fields = [
      field(isReceipt ? "Receipt No" : "Payment No", isReceipt ? `REC-${v.receiptNumber}` : `PAY-${v.paymentNumber}`),
      field("Date", isReceipt ? v.receiptDate : v.paymentDate, "date"),
      field("Party", v.party?.name),
      field("Amount", toNumber(v.amount), "money"),
      field(isReceipt ? "Received in" : "Paid from", v.account?.name),
      field(isReceipt ? "Against sale" : "Against purchase", isReceipt ? (v.sale ? v.sale.invoiceNo : "") : (v.purchase ? `PUR-${v.purchase.purchaseNumber}` : "")),
      field("Reference", v.reference),
      field("Notes", v.notes),
    ];
  } else if (type === "expense") {
    const v = await Expense.findOne(filter).populate("expenseType", "name").populate("account", "name").populate("item", "name").lean();
    if (!v) notFound();
    record = v;
    title = v.expenseType?.name || "Expense";
    fields = [
      field("Expense No", `EXP-${v.expenseNumber}`),
      field("Date", v.expenseDate, "date"),
      field("Expense type", v.expenseType?.name),
      field("Paid to", v.paidTo),
      field("For product", v.item?.name),
      field("Amount", toNumber(v.amount), "money"),
      field(v.taxRate ? `GST (${qty(v.taxRate)}%)` : "GST", toNumber(v.taxAmount), "money"),
      field("Total", toNumber(v.totalAmount), "money"),
      field("Paid from", v.account?.name),
      field("Reference", v.reference),
      field("Notes", v.notes),
    ];
  } else {
    throw new HttpError("Unknown entry type", 400);
  }

  fields.push(field("Saved on", record.createdAt, "datetime"));
  if (record.updatedAt && new Date(record.updatedAt) - new Date(record.createdAt) > 1000) fields.push(field("Last changed", record.updatedAt, "datetime"));
  res.json({ type, id, title, fields: clean(fields), record, editable, lockedHint });
};

module.exports = { getActivity, getActivityEntry };
