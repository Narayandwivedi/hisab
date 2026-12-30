const mongoose = require("mongoose");

class HttpError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

const toNumber = (value, fallback = 0) => {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
};

const round2 = (value) => Math.round(toNumber(value) * 100) / 100;

const isId = (value) => mongoose.Types.ObjectId.isValid(String(value || ""));
const oid = (value) => new mongoose.Types.ObjectId(String(value));

// Next running number for a voucher type, per account (1, 2, 3 ...)
const nextNumber = async (Model, userId, field) => {
  const last = await Model.findOne({ userId }).sort({ [field]: -1 }).select(field).lean();
  return Number(last?.[field] || 0) + 1;
};

// Wraps an async route so a thrown error reaches the error handler
const handle = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

const parseDate = (value, fallback = new Date()) => {
  if (!value) return fallback;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? fallback : d;
};

// ?from=YYYY-MM-DD&to=YYYY-MM-DD -> a Mongo date filter on `field`
const dateRange = (query, field) => {
  const range = {};
  if (query.from) {
    const d = new Date(query.from);
    if (!Number.isNaN(d.getTime())) range.$gte = d;
  }
  if (query.to) {
    const d = new Date(query.to);
    if (!Number.isNaN(d.getTime())) {
      d.setHours(23, 59, 59, 999);
      range.$lte = d;
    }
  }
  return Object.keys(range).length ? { [field]: range } : {};
};

// Purchases have no number of their own: named by the supplier's bill no., else by date
const purchaseLabel = (p) => {
  if (p.supplierInvoice) return `Bill ${p.supplierInvoice}`;
  const date = new Date(p.purchaseDate).toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", day: "2-digit", month: "short", year: "numeric" });
  return `Purchase of ${date}`;
};

module.exports = { purchaseLabel, HttpError, toNumber, round2, isId, oid, nextNumber, handle, parseDate, dateRange };
