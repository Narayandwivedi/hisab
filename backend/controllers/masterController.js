// Items, parties and cash / bank accounts: add, list, edit, delete
const Item = require("../models/Item");
const Party = require("../models/Party");
const Account = require("../models/Account");
const Purchase = require("../models/Purchase");
const Sale = require("../models/Sale");
const Receipt = require("../models/Receipt");
const Payment = require("../models/Payment");
const Expense = require("../models/Expense");
const AccountTransfer = require("../models/AccountTransfer");
const { HttpError, toNumber, round2, isId, parseDate } = require("../utils/helpers");
const { itemStats, partyBalances, accountBalances } = require("../utils/balances");
const { isStateCode, stateName, stateOfGstin } = require("../utils/gstStates");

const pick = (body, fields) => {
  const out = {};
  for (const field of fields) if (body[field] !== undefined) out[field] = body[field];
  return out;
};

const duplicateName = (error, label) => {
  if (error?.code === 11000) throw new HttpError(`A ${label} with this name already exists`);
  throw error;
};

const findOwn = async (Model, req, label) => {
  if (!isId(req.params.id)) throw new HttpError(`${label} not found`, 404);
  const doc = await Model.findOne({ _id: req.params.id, userId: req.userId });
  if (!doc) throw new HttpError(`${label} not found`, 404);
  return doc;
};

/* ---------- Items ---------- */
const ITEM_FIELDS = ["name", "type", "unit", "isPurchased", "isCommission", "purchaseRate", "saleRate", "taxRate", "hsnSac", "trackStock", "openingStock", "description"];

const cleanItem = (body) => {
  const data = pick(body, ITEM_FIELDS);
  for (const n of ["purchaseRate", "saleRate", "taxRate", "openingStock"]) if (data[n] !== undefined) data[n] = Math.max(0, toNumber(data[n]));
  if (data.trackStock !== undefined) data.trackStock = Boolean(data.trackStock);
  if (data.isPurchased !== undefined) data.isPurchased = Boolean(data.isPurchased);
  if (data.isCommission !== undefined) data.isCommission = Boolean(data.isCommission);
  // HSN (goods) / SAC (services) code: 4, 6 or 8 digits, printed on GST invoices
  if (data.hsnSac !== undefined) {
    data.hsnSac = String(data.hsnSac || "").replace(/\s+/g, "");
    if (data.hsnSac && !/^\d{4}(\d{2}(\d{2})?)?$/.test(data.hsnSac)) throw new HttpError("HSN / SAC code must be 4, 6 or 8 digits, e.g. 998314");
  }
  // Our own product: nothing is bought, so no buying cost and no stock to run out of
  if (data.isPurchased === false) Object.assign(data, { purchaseRate: 0, trackStock: false, openingStock: 0, isCommission: false });
  // Commission / broker work: the supplier does each job, so nothing is held in stock
  if (data.isCommission === true) Object.assign(data, { isPurchased: true, trackStock: false, openingStock: 0 });
  return data;
};

const listItems = async (req, res) => res.json(await itemStats(req.userId));

const createItem = async (req, res) => {
  const item = await Item.create({ ...cleanItem(req.body), userId: req.userId }).catch((e) => duplicateName(e, "item"));
  res.status(201).json(item);
};

const updateItem = async (req, res) => {
  const item = await findOwn(Item, req, "Item");
  const data = cleanItem(req.body);
  if (data.isPurchased === false && item.isPurchased !== false && (await Purchase.exists({ userId: req.userId, "items.item": item._id }))) {
    throw new HttpError("This item already has purchases, so it can't be made an own product. Delete those purchases first.");
  }
  const used = { userId: req.userId, "items.item": item._id };
  if (data.isCommission === true && !item.isCommission && (await Purchase.exists({ ...used, fromSale: null }))) {
    throw new HttpError("This item has normal purchases, so it can't become commission work. Delete those purchases first.");
  }
  if (data.isCommission === false && item.isCommission && (await Sale.exists({ ...used, "items.agent": { $ne: null } }))) {
    throw new HttpError("This item has commission sales. Delete those sales first, or keep it as commission work.");
  }
  Object.assign(item, data);
  await item.save().catch((e) => duplicateName(e, "item"));
  res.json(item);
};

const deleteItem = async (req, res) => {
  const item = await findOwn(Item, req, "Item");
  const used = (await Purchase.exists({ userId: req.userId, "items.item": item._id })) || (await Sale.exists({ userId: req.userId, "items.item": item._id }));
  if (used) throw new HttpError("This item is used in a purchase or sale. Delete those entries first.");
  // Expenses booked for this product stay, just no longer tied to it
  await Expense.updateMany({ userId: req.userId, item: item._id }, { $set: { item: null } });
  await item.deleteOne();
  res.json({ message: "Item deleted" });
};

/* ---------- Parties ---------- */
const PARTY_FIELDS = ["name", "type", "contactPerson", "mobile", "email", "address", "city", "state", "pincode", "gstin", "openingBalance", "openingBalanceType"];

const cleanParty = (body) => {
  const data = pick(body, PARTY_FIELDS);
  if (data.openingBalance !== undefined) data.openingBalance = Math.max(0, toNumber(data.openingBalance));
  checkPartyAddress(data);
  return data;
};

// Address checks shared by the party form and the sale form: PIN is 6 digits, state is a GST state,
// and a GSTIN decides the state (they must agree; a blank state takes the GSTIN's)
const checkPartyAddress = (data) => {
  if (data.gstin !== undefined) data.gstin = String(data.gstin || "").trim().toUpperCase();
  if (data.gstin && !/^[0-9]{2}[A-Z0-9]{13}$/.test(data.gstin)) throw new HttpError("GSTIN should be 15 characters, e.g. 22AAAAA0000A1Z5");
  if (data.pincode !== undefined) {
    data.pincode = String(data.pincode || "").trim();
    if (data.pincode && !/^[1-9][0-9]{5}$/.test(data.pincode)) throw new HttpError("PIN code should be 6 digits");
  }
  if (data.state !== undefined) {
    data.state = String(data.state || "").trim();
    if (data.state && !isStateCode(data.state)) throw new HttpError("Choose the state from the list");
  }
  const gstinState = stateOfGstin(data.gstin);
  if (gstinState) {
    if (data.state && data.state !== gstinState) throw new HttpError(`This GSTIN is from ${stateName(gstinState)}, so the state must be ${stateName(gstinState)}`);
    data.state = gstinState;
  }
  return data;
};

const listParties = async (req, res) => res.json(await partyBalances(req.userId));

const getParty = async (req, res) => {
  const party = await findOwn(Party, req, "Party");
  const row = (await partyBalances(req.userId)).find((p) => String(p._id) === String(party._id));
  res.json(row);
};

const createParty = async (req, res) => {
  const party = await Party.create({ ...cleanParty(req.body), userId: req.userId }).catch((e) => duplicateName(e, "party"));
  res.status(201).json(party);
};

const updateParty = async (req, res) => {
  const party = await findOwn(Party, req, "Party");
  Object.assign(party, cleanParty(req.body));
  await party.save().catch((e) => duplicateName(e, "party"));
  res.json(party);
};

const deleteParty = async (req, res) => {
  const party = await findOwn(Party, req, "Party");
  const filter = { userId: req.userId, party: party._id };
  const used = (await Sale.exists(filter)) || (await Purchase.exists(filter)) || (await Receipt.exists(filter)) || (await Payment.exists(filter));
  if (used) throw new HttpError("This party has entries. Delete those entries first.");
  await party.deleteOne();
  res.json({ message: "Party deleted" });
};

/* ---------- Cash & bank accounts ---------- */
const ACCOUNT_FIELDS = ["name", "type", "openingBalance", "notes", "isDefault"];

const cleanAccount = (body) => {
  const data = pick(body, ACCOUNT_FIELDS);
  if (data.openingBalance !== undefined) data.openingBalance = toNumber(data.openingBalance);
  if (data.isDefault !== undefined) data.isDefault = Boolean(data.isDefault);
  return data;
};

// Only one account is the default
const keepOneDefault = async (userId, account) => {
  if (account.isDefault) await Account.updateMany({ userId, _id: { $ne: account._id } }, { $set: { isDefault: false } });
};

const listAccounts = async (req, res) => res.json(await accountBalances(req.userId));

const createAccount = async (req, res) => {
  const account = await Account.create({ ...cleanAccount(req.body), userId: req.userId }).catch((e) => duplicateName(e, "account"));
  await keepOneDefault(req.userId, account);
  res.status(201).json(account);
};

const updateAccount = async (req, res) => {
  const account = await findOwn(Account, req, "Account");
  Object.assign(account, cleanAccount(req.body));
  await account.save().catch((e) => duplicateName(e, "account"));
  await keepOneDefault(req.userId, account);
  res.json(account);
};

const deleteAccount = async (req, res) => {
  const account = await findOwn(Account, req, "Account");
  const filter = { userId: req.userId, account: account._id };
  const transferFilter = { userId: req.userId, $or: [{ fromAccount: account._id }, { toAccount: account._id }] };
  if ((await Receipt.exists(filter)) || (await Payment.exists(filter)) || (await Sale.exists(filter)) || (await Purchase.exists(filter)) || (await Expense.exists(filter)) || (await AccountTransfer.exists(transferFilter))) {
    throw new HttpError("Money entries use this account. Delete or move them first.");
  }
  await account.deleteOne();
  res.json({ message: "Account deleted" });
};

/* ---------- Transfers between own accounts (e.g. cash deposited in the bank) ---------- */
const createTransfer = async (req, res) => {
  const amount = round2(toNumber(req.body.amount, NaN));
  if (!(amount > 0)) throw new HttpError("Enter the amount");
  const { fromAccount, toAccount } = req.body;
  if (!isId(fromAccount) || !isId(toAccount)) throw new HttpError("Choose both accounts");
  if (String(fromAccount) === String(toAccount)) throw new HttpError("Choose two different accounts");
  const owned = await Account.countDocuments({ userId: req.userId, _id: { $in: [fromAccount, toAccount] } });
  if (owned !== 2) throw new HttpError("Account not found", 404);
  const transfer = await AccountTransfer.create({
    userId: req.userId,
    fromAccount,
    toAccount,
    amount,
    transferDate: parseDate(req.body.date),
    notes: String(req.body.notes || "").trim(),
  });
  res.status(201).json(transfer);
};

const deleteTransfer = async (req, res) => {
  const transfer = await findOwn(AccountTransfer, req, "Transfer");
  await transfer.deleteOne();
  res.json({ message: "Transfer deleted" });
};

module.exports = {
  listItems, createItem, updateItem, deleteItem,
  listParties, getParty, createParty, updateParty, deleteParty, checkPartyAddress,
  listAccounts, createAccount, updateAccount, deleteAccount,
  createTransfer, deleteTransfer,
};
