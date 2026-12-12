// Purchases and sales work the same way, so one set of handlers serves both.
// Purchase: bought from a supplier; "paid now" makes a linked Money Paid entry.
// Sale:     sold to a customer;    "received now" makes a linked Money Received entry.
// Commission / broker work: a sale line of a commission item also names the supplier who does the work
// and their rate. Saving the sale makes (or updates) that supplier's purchase bill automatically.
const Item = require("../models/Item");
const Party = require("../models/Party");
const Account = require("../models/Account");
const Purchase = require("../models/Purchase");
const Sale = require("../models/Sale");
const Receipt = require("../models/Receipt");
const Payment = require("../models/Payment");
const User = require("../models/User");
const { writeSaleInvoicePdf } = require("../utils/saleInvoicePdf");
const { saleNumbers, financialYearOf, formatInvoiceNo, nextInvoiceNumber, nextSerialNo } = require("../utils/saleNumbers");
const { sellerState, splitTax } = require("../utils/gstStates");
const { checkPartyAddress } = require("./masterController");
const { ATTACHMENT_FIELDS, FILE_SELECT, readAttachments, idsOf, dropUnused } = require("../utils/attachments");
const { HttpError, toNumber, round2, isId, oid, nextNumber, parseDate, dateRange } = require("../utils/helpers");

const KINDS = {
  purchase: {
    Model: Purchase,
    label: "Purchase",
    numberField: "purchaseNumber",
    sortField: "purchaseNumber",
    dateField: "purchaseDate",
    extraFields: ["supplierInvoice"],
    Money: Payment,
    moneyRef: "purchase",
    moneyNumber: "paymentNumber",
    moneyDate: "paymentDate",
  },
  sale: {
    Model: Sale,
    label: "Sale",
    numberField: "invoiceNumber",
    sortField: "serialNo",
    dateField: "saleDate",
    extraFields: [],
    Money: Receipt,
    moneyRef: "sale",
    moneyNumber: "receiptNumber",
    moneyDate: "receiptDate",
  },
};

// Checks the lines and works out each line's amount, tax and total
const buildLines = async (userId, rawLines, kind, noTax = false) => {
  const lines = (Array.isArray(rawLines) ? rawLines : []).filter((l) => l && l.item);
  if (!lines.length) throw new HttpError("Add at least one item");
  if (lines.some((l) => !isId(l.item))) throw new HttpError("Pick a valid item on every line");

  const items = await Item.find({ userId, _id: { $in: lines.map((l) => l.item) } }).lean();
  const itemMap = new Map(items.map((i) => [String(i._id), i]));
  // Suppliers named on commission lines must be this account's parties
  const agentIds = lines.map((l) => l.agent).filter(isId);
  const partyIds = new Set((await Party.find({ userId, _id: { $in: agentIds } }).select("_id").lean()).map((p) => String(p._id)));

  return lines.map((line, index) => {
    const item = itemMap.get(String(line.item));
    if (!item) throw new HttpError(`Line ${index + 1}: item not found`);
    if (kind === "purchase" && item.isPurchased === false) {
      throw new HttpError(`"${item.name}" is your own product, so it can't be purchased. Change it in Items if you do buy it.`);
    }
    if (kind === "purchase" && item.isCommission) {
      throw new HttpError(`"${item.name}" is commission work. Its supplier bill is made from the sale, so just add it in Sales.`);
    }
    const quantity = toNumber(line.quantity, NaN);
    const rate = toNumber(line.rate, NaN);
    if (!(quantity > 0)) throw new HttpError(`Line ${index + 1}: enter a quantity`);
    if (!(rate >= 0)) throw new HttpError(`Line ${index + 1}: enter a rate`);
    const taxRate = noTax ? 0 : Math.max(0, toNumber(line.taxRate ?? item.taxRate));
    const amount = round2(quantity * rate);
    const taxAmount = round2((amount * taxRate) / 100);
    const out = { item: item._id, itemName: item.name, unit: item.unit, quantity, rate, taxRate, amount, taxAmount, total: round2(amount + taxAmount) };
    if (kind === "sale" && item.isCommission) {
      if (!isId(line.agent) || !partyIds.has(String(line.agent))) throw new HttpError(`Line ${index + 1}: select the supplier who does "${item.name}"`);
      const costRate = toNumber(line.costRate, NaN);
      if (!(costRate >= 0)) throw new HttpError(`Line ${index + 1}: enter the supplier's rate`);
      Object.assign(out, { agent: oid(line.agent), costRate, costAmount: round2(quantity * costRate) });
      const vehicleNo = String(line.vehicleNo || "").trim().toUpperCase();
      if (vehicleNo) out.vehicleNo = vehicleNo;
    }
    return out;
  });
};

const readParty = async (userId, partyId) => {
  if (!isId(partyId)) throw new HttpError("Select a party");
  const party = await Party.findOne({ _id: partyId, userId }).select("_id").lean();
  if (!party) throw new HttpError("Party not found", 404);
  return party._id;
};

// Unregistered customer: from this taxable value the invoice needs the full address (CGST Rule 46)
const FULL_ADDRESS_FROM = 50000;
const ADDRESS_FIELDS = ["address", "city", "state", "pincode"];

/**
 * The customer side of a GST sale: GSTIN, billing address, place of supply and whether it is inter-state.
 * What the form sends (partyGstin, billingAddress) is also saved on the party; anything not sent comes from the party.
 * Services: the place of supply is the customer's state (for a GSTIN holder, the GSTIN's state).
 */
const readGstCustomer = async (userId, partyId, body, subtotal) => {
  const [party, user] = await Promise.all([Party.findOne({ _id: partyId, userId }), User.findById(userId).lean()]);
  const seller = sellerState(user);
  if (!seller) throw new HttpError("Add your business state (or your GSTIN) in Settings first. GST needs it to decide CGST + SGST or IGST.");

  const sentAddress = body.billingAddress && typeof body.billingAddress === "object" ? body.billingAddress : {};
  const customer = { gstin: body.partyGstin !== undefined ? body.partyGstin : party?.gstin || "" };
  for (const field of ADDRESS_FIELDS) customer[field] = sentAddress[field] !== undefined ? String(sentAddress[field] || "").trim() : party?.[field] || "";
  checkPartyAddress(customer);

  if (!customer.state) throw new HttpError("Choose the customer's state. GST needs it to decide CGST + SGST or IGST.");
  if (customer.gstin || subtotal >= FULL_ADDRESS_FROM) {
    const missing = [["address", "address line"], ["city", "city"], ["pincode", "PIN code"]].filter(([f]) => !customer[f]).map(([, label]) => label);
    if (missing.length) {
      throw new HttpError(`${customer.gstin ? "For a customer with a GSTIN" : `For a GST bill of ${FULL_ADDRESS_FROM.toLocaleString("en-IN")} or more`} the full address is needed. Add the ${missing.join(", ")}.`);
    }
  }

  // Keep the party up to date with what was typed on the sale
  if (party) {
    let changed = false;
    for (const field of ["gstin", ...ADDRESS_FIELDS]) {
      if (customer[field] && party[field] !== customer[field]) { party[field] = customer[field]; changed = true; }
    }
    if (changed) await party.save();
  }

  return {
    partyGstin: customer.gstin,
    placeOfSupply: customer.state,
    interState: customer.state !== seller,
    billingAddress: Object.fromEntries(ADDRESS_FIELDS.map((f) => [f, customer[f]])),
  };
};

const NO_GST = { partyGstin: "", placeOfSupply: "", interState: false, cgst: 0, sgst: 0, igst: 0 };

const readAccount = async (userId, accountId) => {
  if (isId(accountId)) {
    const account = await Account.findOne({ _id: accountId, userId }).select("_id").lean();
    if (account) return account._id;
  }
  const fallback = await Account.findOne({ userId }).sort({ isDefault: -1, createdAt: 1 }).select("_id").lean();
  if (!fallback) throw new HttpError("Add a cash or bank account first");
  return fallback._id;
};

// Total money received / paid against each voucher, split into the linked "now" entry and the rest
const moneyByVoucher = async (cfg, userId, voucherIds) => {
  const rows = await cfg.Money.find({ userId, [cfg.moneyRef]: { $in: voucherIds } }).populate("account", "name type").lean();
  const map = new Map();
  for (const row of rows) {
    const key = String(row[cfg.moneyRef]);
    const entry = map.get(key) || { settled: 0, nowAmount: 0, nowAccount: null, nowAccountName: "", nowAccountType: "" };
    entry.settled += row.amount;
    if (row.source !== "manual") {
      entry.nowAmount += row.amount;
      entry.nowAccount = row.account?._id || null;
      entry.nowAccountName = row.account?.name || "";
      entry.nowAccountType = row.account?.type || "";
    }
    map.set(key, entry);
  }
  return map;
};

const withMoney = (voucher, money) => {
  const m = money || { settled: 0, nowAmount: 0, nowAccount: null, nowAccountName: "", nowAccountType: "" };
  return {
    ...voucher,
    settledAmount: round2(m.settled),
    pendingAmount: round2(Math.max(0, voucher.totalAmount - m.settled)),
    nowAmount: round2(m.nowAmount),
    nowAccount: m.nowAccount,
    // How the bill was settled when it was made: the account the "paid / received now" money went through
    nowAccountName: m.nowAccountName,
    nowAccountType: m.nowAccountType,
    paymentStatus: m.settled <= 0 ? "credit" : m.settled + 0.001 >= voucher.totalAmount ? "paid" : "partial",
  };
};

// Creates, changes or removes the linked "paid / received now" entry of a voucher
const syncNowMoney = async (cfg, userId, voucher, nowAmount, accountId) => {
  const existing = await cfg.Money.findOne({ userId, [cfg.moneyRef]: voucher._id, source: { $ne: "manual" } });
  if (!(nowAmount > 0)) {
    if (existing) await existing.deleteOne();
    return;
  }
  const account = await readAccount(userId, accountId);
  const fields = {
    party: voucher.party,
    amount: round2(nowAmount),
    account,
    [cfg.moneyDate]: voucher[cfg.dateField],
    notes: `Against ${cfg.label.toLowerCase()} #${voucher[cfg.numberField]}`,
  };
  if (existing) {
    Object.assign(existing, fields);
    await existing.save();
  } else {
    await cfg.Money.create({
      ...fields,
      userId,
      [cfg.moneyRef]: voucher._id,
      source: cfg.moneyRef,
      [cfg.moneyNumber]: await nextNumber(cfg.Money, userId, cfg.moneyNumber),
    });
  }
};

// GST sale or not. Sent by the sale form; when it isn't (e.g. voice entry), any line with GST makes it a GST sale.
const readIsGst = (body) => {
  if (body.isGst !== undefined) return body.isGst === true || body.isGst === "true";
  return (Array.isArray(body.items) ? body.items : []).some((l) => toNumber(l?.taxRate) > 0);
};

const readBody = async (cfg, req) => {
  const isSale = cfg.moneyRef === "sale";
  const isGst = isSale ? readIsGst(req.body) : true;
  const items = await buildLines(req.userId, req.body.items, cfg.moneyRef, !isGst);
  const subtotal = round2(items.reduce((s, l) => s + l.amount, 0));
  const taxAmount = round2(items.reduce((s, l) => s + l.taxAmount, 0));
  const data = {
    party: await readParty(req.userId, req.body.party),
    [cfg.dateField]: parseDate(req.body.date),
    items,
    subtotal,
    taxAmount,
    totalAmount: round2(subtotal + taxAmount),
    notes: String(req.body.notes || "").trim(),
  };
  for (const field of cfg.extraFields) data[field] = String(req.body[field] || "").trim();
  if (isSale) {
    data.isGst = isGst;
    if (isGst) {
      const gst = await readGstCustomer(req.userId, data.party, req.body, subtotal);
      Object.assign(data, gst, splitTax(taxAmount, gst.interState));
    } else {
      Object.assign(data, NO_GST);
      // Still remember the address the bill was made to, when the party has one
      const party = await Party.findOne({ _id: data.party, userId: req.userId }).lean();
      data.billingAddress = Object.fromEntries(ADDRESS_FIELDS.map((f) => [f, party?.[f] || ""]));
    }
  }
  Object.assign(data, await readAttachments(isSale ? "sale" : "purchase", req.userId, req.body));
  const nowAmount = Math.max(0, toNumber(req.body.nowAmount));
  return { data, nowAmount };
};

const findVoucher = async (cfg, req) => {
  if (!isId(req.params.id)) throw new HttpError(`${cfg.label} not found`, 404);
  const voucher = await cfg.Model.findOne({ _id: req.params.id, userId: req.userId });
  if (!voucher) throw new HttpError(`${cfg.label} not found`, 404);
  return voucher;
};

// A supplier bill made by a commission sale changes only through that sale
const refuseAutoBill = (cfg, voucher) => {
  if (voucher.fromSale) throw new HttpError("This purchase was made by a commission sale. Edit or delete that sale instead.");
};

/* ---------- Commission work: the supplier bills behind a sale ---------- */

// The bill each supplier on the sale should have: one bill per supplier
const plannedSupplierBills = (items) => {
  const bySupplier = new Map();
  for (const line of items) {
    if (!line.agent) continue;
    const key = String(line.agent);
    const lines = bySupplier.get(key) || [];
    lines.push({
      item: line.item, itemName: line.itemName, unit: line.unit, quantity: line.quantity,
      rate: line.costRate, taxRate: 0, amount: line.costAmount, taxAmount: 0, total: line.costAmount,
      ...(line.vehicleNo ? { vehicleNo: line.vehicleNo } : {}),
    });
    bySupplier.set(key, lines);
  }
  return bySupplier;
};

// "Paid upfront" to each supplier, sent with the sale as { supplierId: { amount, account } }.
// Returns null when the sale didn't send it (e.g. voice entry): then whatever was paid upfront stays as it is.
const readSupplierPaid = (body) => {
  if (!body.supplierPaid || typeof body.supplierPaid !== "object") return null;
  const out = new Map();
  for (const [supplier, v] of Object.entries(body.supplierPaid)) {
    if (!isId(supplier)) continue;
    out.set(supplier, { amount: Math.max(0, toNumber(v?.amount)), account: v?.account });
  }
  return out;
};

// Before a sale is saved: what is paid to each supplier (upfront + separately) must fit their bill
const checkSupplierBills = async (userId, saleId, newItems, supplierPaid) => {
  const bills = saleId ? await Purchase.find({ userId, fromSale: saleId }).lean() : [];
  const planned = plannedSupplierBills(newItems);
  const money = await moneyByVoucher(KINDS.purchase, userId, bills.map((b) => b._id));
  for (const [supplier, lines] of planned) {
    const newTotal = round2(lines.reduce((n, l) => n + l.amount, 0));
    const bill = bills.find((b) => String(b.party) === supplier);
    const m = (bill && money.get(String(bill._id))) || { settled: 0, nowAmount: 0 };
    const manual = round2(m.settled - m.nowAmount);
    const upfront = supplierPaid ? supplierPaid.get(supplier)?.amount || 0 : Math.min(m.nowAmount, newTotal);
    if (manual > newTotal + 0.001) {
      throw new HttpError(`₹${manual} was already paid to this supplier against PUR-${bill.purchaseNumber}; the new supplier rate makes their bill only ₹${newTotal}`);
    }
    if (upfront + manual > newTotal + 0.001) {
      throw new HttpError(manual
        ? `Paid upfront to the supplier (₹${round2(upfront)}) plus ₹${manual} paid separately is more than their bill (₹${newTotal})`
        : `Paid upfront to the supplier (₹${round2(upfront)}) is more than what they charge (₹${newTotal})`);
    }
  }
};

// After a sale is saved: make, update or remove its supplier bills
const syncSupplierBills = async (userId, sale, supplierPaid = null) => {
  const planned = plannedSupplierBills(sale.items);
  const existing = await Purchase.find({ userId, fromSale: sale._id });
  for (const bill of existing) {
    if (!planned.has(String(bill.party))) await deleteVoucher("purchase", userId, bill);
  }
  for (const [supplier, items] of planned) {
    const total = round2(items.reduce((n, l) => n + l.amount, 0));
    const data = {
      party: oid(supplier),
      purchaseDate: sale.saleDate,
      items,
      subtotal: total,
      taxAmount: 0,
      totalAmount: total,
      notes: `Commission work for sale ${sale.invoiceNo}`,
    };
    const bill = existing.find((b) => String(b.party) === supplier) || null;
    // "Paid upfront" from the sale form; if the sale didn't send it, keep what was paid upfront before (never more than the bill)
    const money = bill ? (await moneyByVoucher(KINDS.purchase, userId, [bill._id])).get(String(bill._id)) : null;
    const sent = supplierPaid?.get(supplier);
    const nowAmount = supplierPaid ? sent?.amount || 0 : Math.min(money?.nowAmount || 0, total);
    const nowAccount = sent?.account || money?.nowAccount;
    await saveVoucher("purchase", userId, bill, data, nowAmount, nowAccount, { fromSale: sale._id });
  }
};

const sameAsCustomer = (data) => {
  if (data.items.some((l) => l.agent && String(l.agent) === String(data.party))) {
    throw new HttpError("The customer and the supplier on a commission line can't be the same party");
  }
};

// Creates (voucher = null) or updates a sale / purchase and its "received / paid now" entry.
// `extra` adds fields such as the job it belongs to.
const saveVoucher = async (kind, userId, voucher, data, nowAmount, nowAccount, extra = {}) => {
  const cfg = KINDS[kind];
  const word = kind === "sale" ? "received" : "paid";
  let alreadySettled = 0;
  if (voucher) {
    const others = await cfg.Money.aggregate([
      { $match: { userId: oid(userId), [cfg.moneyRef]: voucher._id, source: "manual" } },
      { $group: { _id: null, total: { $sum: "$amount" } } },
    ]);
    alreadySettled = toNumber(others[0]?.total);
  }
  if (nowAmount + alreadySettled > data.totalAmount + 0.001) {
    throw new HttpError(alreadySettled
      ? `Already ${word} ${round2(alreadySettled)} separately; with ${round2(nowAmount)} now that's more than the bill total (${data.totalAmount})`
      : `Amount ${word} now (${round2(nowAmount)}) is more than the bill total (${data.totalAmount})`);
  }

  // Sale: serial no, financial year and invoice number in its GST / non-GST series
  const numbers = kind === "sale"
    ? await saleNumbers(userId, data, voucher)
    : voucher ? {} : { [cfg.numberField]: await nextNumber(cfg.Model, userId, cfg.numberField) };
  if (!voucher) {
    voucher = await cfg.Model.create({ ...data, ...extra, ...numbers, userId });
  } else {
    const partyChanged = String(voucher.party) !== String(data.party);
    const filesBefore = idsOf(kind, voucher);
    Object.assign(voucher, data, extra, numbers);
    await voucher.save();
    await dropUnused(userId, filesBefore, idsOf(kind, voucher));
    // Money entries against this bill follow it to the new party
    if (partyChanged) await cfg.Money.updateMany({ userId, [cfg.moneyRef]: voucher._id }, { $set: { party: voucher.party } });
  }
  await syncNowMoney(cfg, userId, voucher, nowAmount, nowAccount);
  return voucher;
};

// The linked "now" entry goes with it; money entered separately stays, just no longer tied to this bill
const deleteVoucher = async (kind, userId, voucher) => {
  const cfg = KINDS[kind];
  await cfg.Money.deleteMany({ userId, [cfg.moneyRef]: voucher._id, source: { $ne: "manual" } });
  await cfg.Money.updateMany({ userId, [cfg.moneyRef]: voucher._id }, { $set: { [cfg.moneyRef]: null } });
  await voucher.deleteOne();
  await dropUnused(userId, idsOf(kind, voucher));
};

const handlers = (kind) => {
  const cfg = KINDS[kind];

  const list = async (req, res) => {
    const filter = { userId: oid(req.userId), ...dateRange(req.query, cfg.dateField) };
    if (isId(req.query.party)) filter.party = oid(req.query.party);
    if (isId(req.query.item)) filter["items.item"] = oid(req.query.item);
    const vouchers = await cfg.Model.find(filter).populate("party", "name mobile").populate(kind === "purchase" ? { path: "fromSale", select: "invoiceNo" } : { path: "items.agent", select: "name" }).populate(ATTACHMENT_FIELDS[kind].map((path) => ({ path, select: FILE_SELECT }))).sort({ [cfg.dateField]: -1, [cfg.sortField]: -1 }).lean();
    const money = await moneyByVoucher(cfg, req.userId, vouchers.map((v) => v._id));
    res.json(vouchers.map((v) => withMoney(v, money.get(String(v._id)))));
  };

  const getOne = async (req, res) => {
    const voucher = await findVoucher(cfg, req);
    await voucher.populate("party", "name mobile email address gstin");
    await voucher.populate(ATTACHMENT_FIELDS[kind].map((path) => ({ path, select: FILE_SELECT })));
    const money = await moneyByVoucher(cfg, req.userId, [voucher._id]);
    const out = withMoney(voucher.toObject(), money.get(String(voucher._id)));
    if (kind === "sale") {
      // The supplier side of commission work: what each supplier charged and what was paid to them
      const bills = await Purchase.find({ userId: req.userId, fromSale: voucher._id }).populate("party", "name").lean();
      const billMoney = await moneyByVoucher(KINDS.purchase, req.userId, bills.map((b) => b._id));
      out.supplierBills = bills.map((b) => {
        const m = withMoney(b, billMoney.get(String(b._id)));
        return {
          _id: b._id, purchaseNumber: b.purchaseNumber, party: b.party, totalAmount: b.totalAmount,
          nowAmount: m.nowAmount, nowAccount: m.nowAccount, settledAmount: m.settledAmount, pendingAmount: m.pendingAmount,
        };
      });
    }
    res.json(out);
  };

  const create = async (req, res) => {
    const { data, nowAmount } = await readBody(cfg, req);
    const supplierPaid = kind === "sale" ? readSupplierPaid(req.body) : null;
    if (kind === "sale") {
      sameAsCustomer(data);
      await checkSupplierBills(req.userId, null, data.items, supplierPaid);
    }
    const voucher = await saveVoucher(kind, req.userId, null, data, nowAmount, req.body.nowAccount);
    if (kind === "sale") await syncSupplierBills(req.userId, voucher, supplierPaid);
    res.status(201).json(voucher);
  };

  const update = async (req, res) => {
    const voucher = await findVoucher(cfg, req);
    refuseAutoBill(cfg, voucher);
    const { data, nowAmount } = await readBody(cfg, req);
    const supplierPaid = kind === "sale" ? readSupplierPaid(req.body) : null;
    if (kind === "sale") {
      sameAsCustomer(data);
      await checkSupplierBills(req.userId, voucher._id, data.items, supplierPaid);
    }
    await saveVoucher(kind, req.userId, voucher, data, nowAmount, req.body.nowAccount);
    if (kind === "sale") await syncSupplierBills(req.userId, voucher, supplierPaid);
    res.json(voucher);
  };

  const remove = async (req, res) => {
    const voucher = await findVoucher(cfg, req);
    refuseAutoBill(cfg, voucher);
    if (kind === "sale") {
      for (const bill of await Purchase.find({ userId: req.userId, fromSale: voucher._id })) await deleteVoucher("purchase", req.userId, bill);
    }
    await deleteVoucher(kind, req.userId, voucher);
    res.json({ message: `${cfg.label} deleted` });
  };

  // Sale invoice as a PDF, opened in a new tab
  const invoicePdf = async (req, res) => {
    const voucher = await findVoucher(cfg, req);
    await voucher.populate("party", "name mobile email address gstin");
    const [user, money] = await Promise.all([
      User.findById(req.userId).lean(),
      moneyByVoucher(cfg, req.userId, [voucher._id]),
    ]);
    const paid = money.get(String(voucher._id))?.settled || 0;
    const fileName = `${voucher.invoiceNo}-${String(voucher.party?.name || "invoice").replace(/[^a-zA-Z0-9_-]+/g, "_").slice(0, 60)}.pdf`;
    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("Content-Disposition", `inline; filename="${fileName}"`);
    await writeSaleInvoicePdf(res, { sale: voucher.toObject(), user, paid });
  };

  // Next number for a new bill. Sale: ?isGst=true|false&date=YYYY-MM-DD picks the series; also gives the serial no.
  const nextNo = async (req, res) => {
    if (kind !== "sale") return res.json({ next: await nextNumber(cfg.Model, req.userId, cfg.numberField) });
    const isGst = req.query.isGst === "true";
    const financialYear = financialYearOf(parseDate(req.query.date));
    const invoiceNumber = await nextInvoiceNumber(req.userId, isGst, financialYear);
    res.json({ next: invoiceNumber, invoiceNo: formatInvoiceNo({ isGst, financialYear, invoiceNumber }), serialNo: await nextSerialNo(req.userId) });
  };

  return { list, getOne, create, update, remove, nextNo, invoicePdf };
};

module.exports = {
  purchase: handlers("purchase"),
  sale: handlers("sale"),
};
