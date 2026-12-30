const mongoose = require("mongoose");
const ActivityLog = require("../models/ActivityLog");
const requestContext = require("./requestContext");
const { stateName } = require("./gstStates");
const { purchaseLabel } = require("./helpers");

/*
 * The hidden activity log. A Mongoose plugin (install() below) records every create, edit and delete made
 * during a request, with readable values: an edit lists each field's old and new value, a delete lists
 * everything the record held. Nothing is logged outside a request (start-up migrations) and a failed log
 * never fails the user's action.
 */

const IST = "Asia/Kolkata";
// Most records one bulk update / delete logs one by one
const MAX_BULK = 500;

const inr = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 2 });
const num = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 4 });
const money = (value) => `₹${inr.format(Number(value || 0))}`;
const join = (...parts) => parts.filter(Boolean).join(" · ");

// The records that are logged: what one is called, and the name it gets in the log.
// `ref(id)` gives the readable name of a record it points to (party, account ...).
const ENTITIES = {
  Sale: { label: "Sale", name: (d, ref) => join(d.invoiceNo, ref(d.party)) },
  Purchase: { label: "Purchase", name: (d, ref) => join(d.supplierInvoice && `Bill ${d.supplierInvoice}`, ref(d.party)) },
  Receipt: { label: "Money received", name: (d, ref) => join(`#${d.receiptNumber}`, ref(d.party), money(d.amount)) },
  Payment: { label: "Money paid", name: (d, ref) => join(`#${d.paymentNumber}`, ref(d.party), money(d.amount)) },
  Expense: { label: "Expense", name: (d, ref) => join(`#${d.expenseNumber}`, ref(d.expenseType), money(d.totalAmount)) },
  AccountTransfer: { label: "Transfer", name: (d, ref) => join(`${ref(d.fromAccount)} → ${ref(d.toAccount)}`, money(d.amount)) },
  Party: { label: "Party", name: (d) => d.name },
  Item: { label: "Item", name: (d) => d.name },
  Unit: { label: "Unit", name: (d) => d.name },
  Account: { label: "Cash / bank account", name: (d) => d.name },
  ExpenseType: { label: "Expense type", name: (d) => d.name },
  Lead: { label: "Lead", name: (d) => join(d.name, d.company) },
  LeadPurpose: { label: "Lead purpose", name: (d) => d.name },
  Attachment: { label: "File", name: (d) => d.name },
  User: { label: "Business profile", name: (d) => d.name },
};

// How a record another one points to is named
const REF_NAMES = {
  Sale: { select: "invoiceNo", name: (d) => d.invoiceNo },
  Purchase: { select: "supplierInvoice purchaseDate", name: purchaseLabel },
  Receipt: { select: "receiptNumber", name: (d) => `Receipt #${d.receiptNumber}` },
  Payment: { select: "paymentNumber", name: (d) => `Payment #${d.paymentNumber}` },
  Expense: { select: "expenseNumber", name: (d) => `Expense #${d.expenseNumber}` },
};
const DEFAULT_REF_NAME = { select: "name", name: (d) => d.name };

const SKIP = new Set(["_id", "__v", "userId", "createdAt", "updatedAt", "password"]);

const LABELS = {
  gstin: "GSTIN",
  partyGstin: "Customer GSTIN",
  hsnSac: "HSN / SAC",
  taxRate: "GST %",
  taxAmount: "GST amount",
  cgst: "CGST",
  sgst: "SGST",
  igst: "IGST",
  isGst: "GST bill",
  interState: "Inter-state",
  invoiceNo: "Invoice no.",
  invoiceNumber: "Invoice number",
  serialNo: "Serial no.",
  ifsc: "IFSC",
  upiId: "UPI ID",
  isDefault: "Default account",
  isPurchased: "Bought from a supplier",
  isCommission: "Commission work",
  vehicleNo: "Vehicle no.",
  agent: "Supplier (does the work)",
  costRate: "Supplier rate",
  costAmount: "Supplier amount",
  fromSale: "Made from sale",
  supplierInvoice: "Supplier bill no.",
  mimeType: "File type",
  fileName: "Stored as",
  openingBalanceType: "Opening balance is",
  pincode: "PIN code",
  "billingAddress.address": "Billing address",
  "billingAddress.city": "Billing city",
  "billingAddress.state": "Billing state",
  "billingAddress.pincode": "Billing PIN code",
};
const MONEY = new Set(["amount", "totalAmount", "subtotal", "taxAmount", "paidAmount", "openingBalance", "purchaseRate", "saleRate", "rate", "total", "costRate", "costAmount", "cgst", "sgst", "igst"]);
const STATES = new Set(["state", "placeOfSupply", "billingAddress.state"]);
// Arrays of sub-records and what one entry is called
const LINE_LABEL = { items: "Line" };

const lastPart = (path) => path.split(".").pop();
const humanize = (path) => {
  const words = path.replace(/\./g, " ").replace(/([a-z0-9])([A-Z])/g, "$1 $2").toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
};
const labelOf = (path) => LABELS[path] || LABELS[lastPart(path)] || humanize(path);
const getPath = (obj, path) => path.split(".").reduce((o, part) => (o == null ? undefined : o[part]), obj);

const formatDate = (value) => {
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d.toLocaleDateString("en-IN", { timeZone: IST, day: "2-digit", month: "short", year: "numeric" });
};

// ---- Names of the records a record points to ----

// Every (model, id) the record points to, so their names are read in one go
const collectRefs = (schema, obj, out) => {
  if (!obj) return out;
  schema.eachPath((path, type) => {
    if (SKIP.has(path)) return;
    const value = getPath(obj, path);
    if (type.$isMongooseDocumentArray) {
      for (const line of value || []) collectRefs(type.schema, line, out);
      return;
    }
    const ref = type.options?.ref;
    if (ref && value && mongoose.isValidObjectId(value)) {
      if (!out.has(ref)) out.set(ref, new Set());
      out.get(ref).add(String(value));
    }
  });
  return out;
};

// { "Party:<id>": "ABC Traders", ... }
const readRefNames = async (refs) => {
  const names = new Map();
  await Promise.all(
    [...refs].map(async ([modelName, ids]) => {
      if (!mongoose.models[modelName]) return;
      const how = REF_NAMES[modelName] || DEFAULT_REF_NAME;
      const rows = await mongoose.models[modelName].find({ _id: { $in: [...ids] } }).select(how.select).lean();
      for (const row of rows) names.set(`${modelName}:${row._id}`, how.name(row) || "—");
    })
  );
  return names;
};

const refName = (names, modelName, id) => (id ? names.get(`${modelName}:${id}`) || "(deleted)" : null);

// ---- Readable rows: [{ key, label, value, cmp, parts? }] ----

const show = (path, type, value, names) => {
  if (value === undefined || value === null || value === "") return null;
  if (path === "logo") return `Image (${Math.max(1, Math.round((String(value).length * 3) / 4 / 1024))} KB)`;
  const ref = type.options?.ref;
  if (ref) return refName(names, ref, value);
  if (value instanceof Date || type.instance === "Date") return formatDate(value);
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (typeof value === "number") {
    const key = lastPart(path);
    if (MONEY.has(key)) return money(value);
    if (key === "taxRate") return `${num.format(value)}%`;
    return num.format(value);
  }
  if (STATES.has(path)) return stateName(value) ? `${stateName(value)} (${value})` : String(value);
  if (Array.isArray(value)) return value.length ? value.map(String).join(", ") : null;
  return String(value);
};

// One sale / purchase line in a sentence: "1,000 API call WhatsApp API @ ₹2 + 18% GST = ₹2,360"
const lineText = (line, names) => {
  if (!line) return null;
  if (!line.itemName) return null;
  const parts = [`${num.format(Number(line.quantity || 0))}${line.unit ? ` ${line.unit}` : ""} ${line.itemName}`, `@ ${money(line.rate)}`];
  if (line.taxRate) parts.push(`+ ${num.format(line.taxRate)}% GST`);
  parts.push(`= ${money(line.total)}`);
  let text = parts.join(" ");
  if (line.vehicleNo) text += ` · ${line.vehicleNo}`;
  if (line.agent) text += ` · by ${refName(names, "Party", line.agent)} @ ${money(line.costRate)}`;
  if (line.billText) text += ` · billed as "${line.billText}"`;
  return text;
};

const describe = (schema, obj, names) => {
  const rows = [];
  if (!obj) return rows;
  schema.eachPath((path, type) => {
    if (SKIP.has(path)) return;
    const raw = getPath(obj, path);
    if (type.$isMongooseDocumentArray) {
      const label = LINE_LABEL[path] || labelOf(path);
      (raw || []).forEach((line, i) => {
        const parts = describe(type.schema, line, names).map((r) => ({ ...r, key: `${path}.${i}.${r.key}`, label: `${label} ${i + 1} · ${r.label}` }));
        const value = lineText(line, names) || parts.filter((p) => p.value !== null).map((p) => `${p.label}: ${p.value}`).join(", ") || null;
        rows.push({ key: `${path}.${i}`, label: `${label} ${i + 1}`, value, cmp: value, parts, blank: value === null });
      });
      return;
    }
    const value = show(path, type, raw, names);
    // The logo is compared on the image itself, not its size
    // blank: nothing worth listing for a new / deleted record (empty, No, 0)
    rows.push({ key: path, label: labelOf(path), value, cmp: path === "logo" ? raw || null : value, blank: value === null || raw === false || raw === 0 });
  });
  return rows;
};

// Fields worth listing for a new or deleted record: the filled ones
const filled = (rows) => rows.filter((r) => !r.blank);

// [{ field, from, to }] for every field that differs. Lines in both versions are compared field by field.
const diffRows = (before, after) => {
  const a = new Map(before.map((r) => [r.key, r]));
  const b = new Map(after.map((r) => [r.key, r]));
  const keys = [...new Set([...after.map((r) => r.key), ...before.map((r) => r.key)])];
  const out = [];
  for (const key of keys) {
    const from = a.get(key);
    const to = b.get(key);
    if (from?.parts && to?.parts) {
      out.push(...diffRows(from.parts, to.parts));
      continue;
    }
    if ((from?.cmp ?? null) === (to?.cmp ?? null)) continue;
    out.push({ field: (to || from).label, from: from?.value ?? null, to: to?.value ?? null });
  }
  return out;
};

// ---- Writing rows ----

const ACTION_WORD = { create: "Added", update: "Edited", delete: "Deleted" };

const save = (ctx, row) =>
  ActivityLog.create({
    ...row,
    ip: ctx?.ip,
    userAgent: ctx?.userAgent,
    method: ctx?.method,
    path: ctx?.path,
  }).catch((error) => console.error("Activity log error:", error.message));

// What a record looks like before the change: readable rows plus the names in it, read now
// (before the change, so a record it points to that is deleted in the same action still has its name)
const capture = async (Model, obj) => {
  if (!obj) return null;
  const names = await readRefNames(collectRefs(Model.schema, obj, new Map()));
  return { obj, names, rows: describe(Model.schema, obj, names) };
};

const ownerOf = (Model, obj, ctx) => (Model.modelName === "User" ? obj?._id : obj?.userId) || ctx?.userId || null;

// Logs one record's change. `before` / `after` are what capture() returned (null for a new / deleted record).
const logChange = async (ctx, Model, action, before, after, { auto } = {}) => {
  const cfg = ENTITIES[Model.modelName];
  const obj = after?.obj || before?.obj;
  const userId = ownerOf(Model, obj, ctx);
  if (!cfg || !obj || !userId) return;

  let changes;
  if (action === "create") changes = filled(after.rows).map((r) => ({ field: r.label, from: null, to: r.value }));
  else if (action === "delete") changes = filled(before.rows).map((r) => ({ field: r.label, from: r.value, to: null }));
  else changes = diffRows(before.rows, after.rows);
  if (action === "update" && !changes.length) return;

  const names = after?.names || before.names;
  const entityName = cfg.name(obj, (id) => refName(names, refModel(Model, obj, id), id)) || "";
  let record;
  if (action === "delete") {
    record = { ...before.obj };
    delete record.password;
  }
  await save(ctx, {
    userId,
    action,
    entity: Model.modelName,
    entityId: String(obj._id),
    entityName,
    summary: join(`${ACTION_WORD[action]} ${cfg.label.toLowerCase()}`, entityName) || cfg.label,
    changes,
    auto: auto || undefined,
    record,
  });
};

// The model a field holding `id` points to (for naming records in ENTITIES[...].name)
const refModel = (Model, obj, id) => {
  let found = null;
  Model.schema.eachPath((path, type) => {
    if (!found && type.options?.ref && String(getPath(obj, path)) === String(id)) found = type.options.ref;
  });
  return found;
};

// Runs a log step without ever letting it break the user's action
const safely = async (fn) => {
  try {
    return await fn();
  } catch (error) {
    console.error("Activity log error:", error.message);
    return null;
  }
};

// The model being logged, or null when this change is not logged
const trackedModel = (Model) => {
  if (!requestContext.current()) return null;
  return Model && ENTITIES[Model.modelName] ? Model : null;
};

const plugin = (schema) => {
  // ---- One record saved (create, or edit through doc.save()) ----
  schema.pre("save", async function () {
    if (this.$isSubdocument) return;
    const Model = trackedModel(this.constructor);
    if (!Model) return;
    const isNew = this.isNew;
    const before = isNew ? null : await safely(async () => capture(Model, await Model.findById(this._id).lean()));
    this.$locals.activity = { isNew, before, ctx: requestContext.current() };
  });
  schema.post("save", function () {
    const state = this.$locals?.activity;
    if (!state) return;
    delete this.$locals.activity;
    const Model = this.constructor;
    const id = this._id;
    // Read back from the database: the document in memory may hold only some fields
    safely(async () => {
      const after = await capture(Model, await Model.findById(id).lean());
      if (!after) return;
      if (state.isNew) await logChange(state.ctx, Model, "create", null, after);
      else if (state.before) await logChange(state.ctx, Model, "update", state.before, after);
    });
  });

  // ---- One record deleted through doc.deleteOne() ----
  schema.pre("deleteOne", { document: true, query: false }, async function () {
    if (this.$isSubdocument) return;
    const Model = trackedModel(this.constructor);
    if (!Model) return;
    const before = await safely(async () => capture(Model, await Model.findById(this._id).lean()));
    if (before) this.$locals.activityDelete = { before, ctx: requestContext.current() };
  });
  schema.post("deleteOne", { document: true, query: false }, function () {
    const state = this.$locals?.activityDelete;
    if (!state) return;
    delete this.$locals.activityDelete;
    safely(() => logChange(state.ctx, this.constructor, "delete", state.before, null));
  });

  // ---- Changes made in bulk by the app as part of another action (linked records) ----
  const UPDATES = ["updateMany", "updateOne", "findOneAndUpdate"];
  const DELETES = ["deleteMany", "findOneAndDelete"];

  schema.pre([...UPDATES, ...DELETES], { document: false, query: true }, async function () {
    const Model = trackedModel(this.model);
    if (!Model) return;
    const single = this.op === "updateOne" || this.op === "findOneAndUpdate" || this.op === "findOneAndDelete";
    const rows = await safely(() => Model.find(this.getFilter()).limit(single ? 1 : MAX_BULK).lean());
    if (!rows?.length) return;
    const before = await safely(() => Promise.all(rows.map((row) => capture(Model, row))));
    if (before) this._activity = { before, ctx: requestContext.current() };
  });
  schema.post([...UPDATES, ...DELETES], { document: false, query: true }, function () {
    const state = this._activity;
    if (!state) return;
    delete this._activity;
    const Model = this.model;
    const removing = DELETES.includes(this.op);
    safely(async () => {
      if (removing) {
        for (const before of state.before) await logChange(state.ctx, Model, "delete", before, null, { auto: true });
        return;
      }
      const ids = state.before.map((b) => b.obj._id);
      const rows = await Model.find({ _id: { $in: ids } }).lean();
      const byId = new Map(rows.map((r) => [String(r._id), r]));
      for (const before of state.before) {
        const after = await capture(Model, byId.get(String(before.obj._id)));
        if (after) await logChange(state.ctx, Model, "update", before, after, { auto: true });
      }
    });
  });
};

let installed = false;
// Call before any model is defined: Mongoose adds global plugins when a model is compiled.
const install = () => {
  if (installed) return;
  installed = true;
  mongoose.plugin(plugin);
};

// For things that are not a record change: sign-ins. `userId` is the account it is about.
const recordActivity = (req, { userId, action, summary, entity = "User", entityId, entityName }) => {
  if (!userId) return Promise.resolve();
  const ctx = req?.activityContext || requestContext.current();
  return save(ctx, { userId, action, entity, entityId: entityId ? String(entityId) : String(userId), entityName, summary });
};

module.exports = { install, recordActivity, ENTITIES };
