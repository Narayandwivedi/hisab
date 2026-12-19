// Quotation Maker: price offers for any product / business (RTO Sarthi, CrusherBook, ... or another name).
// Draft -> Sent -> Accepted / Rejected (and "expired" when the valid-until date passes with no answer).
// An accepted quotation can be turned into a sale: the sale form opens filled in from it, and once that
// sale is saved it is linked here (see convert).
const Quotation = require("../models/Quotation");
const Item = require("../models/Item");
const Party = require("../models/Party");
const Sale = require("../models/Sale");
const User = require("../models/User");
const { writeQuotationPdf } = require("../utils/quotationPdf");
const { QUOTATION_BUSINESSES } = require("../utils/quotationBusinesses");
const { isStateCode, stateName, stateOfGstin, sellerState, splitTax } = require("../utils/gstStates");
const { HttpError, toNumber, round2, isId, oid, nextNumber, parseDate, dateRange } = require("../utils/helpers");

const STATUSES = ["draft", "sent", "accepted", "rejected"];
const formatQuotationNo = (n) => `QT-${String(n).padStart(4, "0")}`;
const DAY = 24 * 60 * 60 * 1000;
const GSTIN_RE = /^[0-9]{2}[A-Z0-9]{13}$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const text = (v) => String(v ?? "").trim();
const sameName = (name) => ({ $regex: `^${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, $options: "i" });

// Checks the lines and works out each line's discount, taxable amount, GST and total.
// A line names its product / service; picking one from Items (or typing its exact name) links it.
const buildLines = async (userId, rawLines) => {
  const lines = (Array.isArray(rawLines) ? rawLines : []).filter((l) => l && (text(l.itemName) || l.item));
  if (!lines.length) throw new HttpError("Add at least one product or service");
  const ids = lines.map((l) => l.item).filter(isId);
  const names = lines.map((l) => text(l.itemName).toLowerCase()).filter(Boolean);
  const items = await Item.find({ userId, $or: [{ _id: { $in: ids } }, { name: { $in: lines.map((l) => text(l.itemName)).filter(Boolean) } }] })
    .collation({ locale: "en", strength: 2 }).lean();
  const byId = new Map(items.map((i) => [String(i._id), i]));
  const byName = new Map(items.filter((i) => names.includes(i.name.toLowerCase())).map((i) => [i.name.toLowerCase(), i]));

  return lines.map((line, index) => {
    const n = index + 1;
    const linked = (isId(line.item) && byId.get(String(line.item))) || byName.get(text(line.itemName).toLowerCase()) || null;
    const itemName = text(line.itemName) || linked?.name;
    if (!itemName) throw new HttpError(`Line ${n}: enter the product or service`);
    const quantity = toNumber(line.quantity, NaN);
    const rate = toNumber(line.rate, NaN);
    const discount = toNumber(line.discount, 0);
    const taxRate = toNumber(line.taxRate, 0);
    if (!(quantity > 0)) throw new HttpError(`Line ${n}: enter a quantity`);
    if (!(rate >= 0)) throw new HttpError(`Line ${n}: enter a rate`);
    if (discount < 0 || discount > 100) throw new HttpError(`Line ${n}: discount must be between 0 and 100%`);
    if (taxRate < 0 || taxRate > 100) throw new HttpError(`Line ${n}: GST must be between 0 and 100%`);
    const gross = round2(quantity * rate);
    const discountAmount = round2((gross * discount) / 100);
    const amount = round2(gross - discountAmount);
    const taxAmount = round2((amount * taxRate) / 100);
    return {
      item: linked?._id || null,
      itemName,
      description: text(line.description),
      hsnSac: text(line.hsnSac) || linked?.hsnSac || "",
      unit: text(line.unit) || linked?.unit || "",
      quantity, rate, discount, discountAmount, taxRate, amount, taxAmount, total: round2(amount + taxAmount),
    };
  });
};

// Product / business of a saved quotation: required, one of the standard ones.
// A quotation saved earlier with another name may keep that name when edited.
const checkBusiness = (data, current = "") => {
  if (!data.business) throw new HttpError("Choose the product / business");
  const standard = QUOTATION_BUSINESSES.find((b) => b.toLowerCase() === data.business.toLowerCase());
  if (standard) data.business = standard;
  else if (data.business !== current) throw new HttpError(`Product / business must be one of: ${QUOTATION_BUSINESSES.join(", ")}`);
};

// Reads a quotation from the form. Used to save it and to preview it unsaved.
const readQuote = async (req) => {
  const body = req.body || {};
  const items = await buildLines(req.userId, body.items);

  let party = null;
  if (body.party) {
    if (!isId(body.party)) throw new HttpError("Party not found", 404);
    party = await Party.findOne({ _id: body.party, userId: req.userId }).lean();
    if (!party) throw new HttpError("Party not found", 404);
  }
  const customerName = text(body.customerName || party?.name);
  if (!customerName) throw new HttpError("Enter the party / company name or pick a party");
  const customerEmail = text(body.customerEmail).toLowerCase();
  if (customerEmail && !EMAIL_RE.test(customerEmail)) throw new HttpError("Enter a valid email address");
  // Mobile (optional): exactly 10 digits; spaces and dashes are ignored
  const customerMobile = text(body.customerMobile).replace(/[\s-]/g, "");
  if (customerMobile && !/^\d{10}$/.test(customerMobile)) throw new HttpError("Mobile number must be exactly 10 digits (0-9)");
  const customerGstin = text(body.customerGstin).toUpperCase();
  if (customerGstin && !GSTIN_RE.test(customerGstin)) throw new HttpError("GSTIN should be 15 characters, e.g. 22AAAAA0000A1Z5");

  // State: the GSTIN's when there is one. Place of supply: as chosen, else the customer's state.
  const gstinState = stateOfGstin(customerGstin);
  const customerState = gstinState || text(body.customerState);
  if (customerState && !isStateCode(customerState)) throw new HttpError("Choose the customer's state from the list");
  if (gstinState && text(body.customerState) && text(body.customerState) !== gstinState) {
    throw new HttpError(`This GSTIN is from ${stateName(gstinState)}, so the state must be ${stateName(gstinState)}`);
  }
  const placeOfSupply = text(body.placeOfSupply) || customerState;
  if (placeOfSupply && !isStateCode(placeOfSupply)) throw new HttpError("Choose the place of supply from the list");
  const user = await User.findById(req.userId).select("state gstin").lean();
  const seller = sellerState(user);
  const interState = Boolean(placeOfSupply && seller && placeOfSupply !== seller);

  // A date without a time (today when none is sent), like the form sends
  const now = new Date();
  const quotationDate = parseDate(body.quotationDate, new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate())));
  const validUntil = parseDate(body.validUntil, new Date(quotationDate.getTime() + 15 * DAY));
  // Compare calendar days, so "valid until" the same day is fine
  if (validUntil.toISOString().slice(0, 10) < quotationDate.toISOString().slice(0, 10)) throw new HttpError("Valid until can't be before the quotation date");

  const subtotal = round2(items.reduce((s, l) => s + l.quantity * l.rate, 0));
  const discountAmount = round2(items.reduce((s, l) => s + l.discountAmount, 0));
  const taxableAmount = round2(items.reduce((s, l) => s + l.amount, 0));
  const taxAmount = round2(items.reduce((s, l) => s + l.taxAmount, 0));
  const totalAmount = round2(taxableAmount + taxAmount);
  const advanceAmount = round2(Math.max(0, toNumber(body.advanceAmount)));
  if (advanceAmount > totalAmount + 0.001) throw new HttpError("Advance can't be more than the grand total");

  const data = {
    quotationDate,
    validUntil,
    referenceNo: text(body.referenceNo),
    business: text(body.business),
    party: party?._id || null,
    customerName,
    contactPerson: text(body.contactPerson),
    customerMobile,
    customerEmail,
    customerGstin,
    customerAddress: text(body.customerAddress),
    customerState,
    placeOfSupply,
    interState,
    items,
    totalQuantity: round2(items.reduce((s, l) => s + l.quantity, 0)),
    subtotal,
    discountAmount,
    taxableAmount,
    taxAmount,
    ...splitTax(taxAmount, interState),
    totalAmount,
    advanceAmount,
    balanceAmount: round2(totalAmount - advanceAmount),
    paymentTerms: text(body.paymentTerms),
    deliveryTerms: text(body.deliveryTerms),
    validityText: text(body.validityText),
    terms: text(body.terms),
    notes: text(body.notes),
  };
  if (body.status !== undefined) {
    if (!STATUSES.includes(body.status)) throw new HttpError("Status must be Draft, Sent, Accepted or Rejected");
    data.status = body.status;
  }
  return data;
};

// "Save party details": updates the picked party, or the party with the same name, or adds a new customer
const saveParty = async (userId, data) => {
  const details = {
    contactPerson: data.contactPerson, mobile: data.customerMobile, email: data.customerEmail,
    gstin: data.customerGstin, address: data.customerAddress, state: data.customerState,
  };
  const filled = Object.fromEntries(Object.entries(details).filter(([, v]) => v));
  let party = data.party ? await Party.findOne({ _id: data.party, userId }) : await Party.findOne({ userId, name: sameName(data.customerName) });
  if (party) {
    Object.assign(party, filled);
    await party.save();
  } else {
    party = await Party.create({ userId, name: data.customerName, type: "customer", ...filled });
  }
  data.party = party._id;
  return party;
};

const findQuotation = async (req) => {
  if (!isId(req.params.id)) throw new HttpError("Quotation not found", 404);
  const quotation = await Quotation.findOne({ _id: req.params.id, userId: req.userId });
  if (!quotation) throw new HttpError("Quotation not found", 404);
  return quotation;
};

// The sale it was turned into, or null (also when that sale has since been deleted)
const liveSale = async (userId, quotation) => {
  if (!quotation.convertedSale) return null;
  return Sale.findOne({ _id: quotation.convertedSale._id || quotation.convertedSale, userId }).select("invoiceNo totalAmount saleDate").lean();
};

const SALE_SELECT = "invoiceNo totalAmount saleDate";

const list = async (req, res) => {
  const filter = { userId: oid(req.userId), ...dateRange(req.query, "quotationDate") };
  if (STATUSES.includes(req.query.status)) filter.status = req.query.status;
  if (isId(req.query.party)) filter.party = oid(req.query.party);
  if (req.query.business) filter.business = text(req.query.business);
  const quotations = await Quotation.find(filter).populate("convertedSale", SALE_SELECT).sort({ quotationDate: -1, quotationNumber: -1 }).lean();
  res.json(quotations);
};

const getOne = async (req, res) => {
  const quotation = await findQuotation(req);
  await quotation.populate("convertedSale", SALE_SELECT);
  await quotation.populate("party", "name contactPerson mobile email address city state pincode gstin");
  res.json(quotation);
};

// Products / businesses to choose from: the standard ones plus every other name used before
const businesses = async (req, res) => {
  const used = await Quotation.distinct("business", { userId: oid(req.userId), business: { $ne: "" } });
  const extra = used.filter((b) => !QUOTATION_BUSINESSES.some((s) => s.toLowerCase() === b.toLowerCase())).sort((a, b) => a.localeCompare(b));
  res.json({ standard: QUOTATION_BUSINESSES, others: extra });
};

// Next number, and the terms of the last quotation (for the same business when there is one) to start from
const nextNo = async (req, res) => {
  const next = await nextNumber(Quotation, req.userId, "quotationNumber");
  const select = "paymentTerms deliveryTerms validityText terms";
  const business = text(req.query.business);
  const last = (business && await Quotation.findOne({ userId: req.userId, business }).sort({ quotationNumber: -1 }).select(select).lean())
    || await Quotation.findOne({ userId: req.userId }).sort({ quotationNumber: -1 }).select(select).lean();
  res.json({
    next,
    quotationNo: formatQuotationNo(next),
    last: { paymentTerms: last?.paymentTerms || "", deliveryTerms: last?.deliveryTerms || "", validityText: last?.validityText || "", terms: last?.terms || "" },
  });
};

const create = async (req, res) => {
  const data = await readQuote(req);
  checkBusiness(data);
  if (req.body.saveParty) await saveParty(req.userId, data);
  const quotationNumber = await nextNumber(Quotation, req.userId, "quotationNumber");
  const quotation = await Quotation.create({ ...data, userId: req.userId, quotationNumber, quotationNo: formatQuotationNo(quotationNumber) });
  res.status(201).json(quotation);
};

const update = async (req, res) => {
  const quotation = await findQuotation(req);
  const data = await readQuote(req);
  checkBusiness(data, quotation.business);
  // Once it is a sale it stays accepted
  if (data.status && data.status !== "accepted" && (await liveSale(req.userId, quotation))) {
    throw new HttpError("This quotation is already a sale, so it stays Accepted");
  }
  if (req.body.saveParty) await saveParty(req.userId, data);
  Object.assign(quotation, data);
  await quotation.save();
  res.json(quotation);
};

const updateStatus = async (req, res) => {
  const quotation = await findQuotation(req);
  const status = req.body?.status;
  if (!STATUSES.includes(status)) throw new HttpError("Status must be Draft, Sent, Accepted or Rejected");
  if (status !== "accepted" && (await liveSale(req.userId, quotation))) {
    throw new HttpError("This quotation is already a sale, so it stays Accepted");
  }
  quotation.status = status;
  await quotation.save();
  await quotation.populate("convertedSale", SALE_SELECT);
  res.json(quotation);
};

// The sale made from it is a separate entry and stays
const remove = async (req, res) => {
  const quotation = await findQuotation(req);
  await quotation.deleteOne();
  res.json({ message: "Quotation deleted" });
};

// Links the sale made from this quotation (the sale itself is saved by the normal sale form)
const convert = async (req, res) => {
  const quotation = await findQuotation(req);
  if (quotation.status !== "accepted") throw new HttpError("Only an accepted quotation can be turned into a sale");
  const existing = await liveSale(req.userId, quotation);
  if (existing) throw new HttpError(`This quotation is already sale ${existing.invoiceNo}`, 409);
  if (!isId(req.body?.sale)) throw new HttpError("Sale not found", 404);
  const sale = await Sale.findOne({ _id: req.body.sale, userId: req.userId }).select("_id party").lean();
  if (!sale) throw new HttpError("Sale not found", 404);
  quotation.convertedSale = sale._id;
  quotation.convertedAt = new Date();
  // A quotation for someone new now belongs to the party the sale was made to
  if (!quotation.party) quotation.party = sale.party;
  await quotation.save();
  await quotation.populate("convertedSale", SALE_SELECT);
  res.json(quotation);
};

const sendPdf = async (res, quotation, userId, download) => {
  const user = await User.findById(userId).lean();
  const fileName = `${quotation.quotationNo}-${String(quotation.customerName || "quotation").replace(/[^a-zA-Z0-9_-]+/g, "_").slice(0, 60)}.pdf`;
  res.setHeader("Content-Type", "application/pdf");
  res.setHeader("Content-Disposition", `${download ? "attachment" : "inline"}; filename="${fileName}"`);
  await writeQuotationPdf(res, { quotation, user });
};

// Quotation PDF: opens in the browser, or downloads with ?download=1
const pdf = async (req, res) => {
  const quotation = await findQuotation(req);
  await sendPdf(res, quotation.toObject(), req.userId, req.query.download);
};

// The PDF of a quotation still being filled in (nothing is saved)
const preview = async (req, res) => {
  const data = await readQuote(req);
  const quotationNo = text(req.body.quotationNo) || formatQuotationNo(await nextNumber(Quotation, req.userId, "quotationNumber"));
  await sendPdf(res, { ...data, quotationNo, status: data.status || "draft" }, req.userId, false);
};

module.exports = { list, getOne, businesses, nextNo, create, update, updateStatus, remove, convert, pdf, preview };
