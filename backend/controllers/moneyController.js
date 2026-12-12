// Money Received (receipts from customers) and Money Paid (payments to suppliers)
const Party = require("../models/Party");
const Account = require("../models/Account");
const Purchase = require("../models/Purchase");
const Sale = require("../models/Sale");
const Receipt = require("../models/Receipt");
const Payment = require("../models/Payment");
const { HttpError, toNumber, round2, isId, oid, nextNumber, parseDate, dateRange } = require("../utils/helpers");

const KINDS = {
  receipt: {
    Model: Receipt,
    label: "Money received entry",
    numberField: "receiptNumber",
    dateField: "receiptDate",
    refField: "sale",
    RefModel: Sale,
    refLabel: "sale",
    refNumber: "invoiceNo",
  },
  payment: {
    Model: Payment,
    label: "Money paid entry",
    numberField: "paymentNumber",
    dateField: "paymentDate",
    refField: "purchase",
    RefModel: Purchase,
    refLabel: "purchase",
    refNumber: "purchaseNumber",
  },
};

const handlers = (kind) => {
  const cfg = KINDS[kind];

  const readBody = async (req, exceptId = null) => {
    const amount = round2(toNumber(req.body.amount, NaN));
    if (!(amount > 0)) throw new HttpError("Enter the amount");

    if (!isId(req.body.party)) throw new HttpError("Select a party");
    const party = await Party.findOne({ _id: req.body.party, userId: req.userId }).select("_id").lean();
    if (!party) throw new HttpError("Party not found", 404);

    if (!isId(req.body.account)) throw new HttpError("Select the cash / bank account");
    const account = await Account.findOne({ _id: req.body.account, userId: req.userId }).select("_id").lean();
    if (!account) throw new HttpError("Account not found", 404);

    // Optional bill this money is against; it must be the same party's and still have that much pending
    let ref = null;
    if (isId(req.body[cfg.refField])) {
      const bill = await cfg.RefModel.findOne({ _id: req.body[cfg.refField], userId: req.userId }).lean();
      if (!bill) throw new HttpError(`That ${cfg.refLabel} was not found`, 404);
      if (String(bill.party) !== String(party._id)) throw new HttpError(`That ${cfg.refLabel} belongs to another party`);
      const settled = await cfg.Model.aggregate([
        { $match: { userId: oid(req.userId), [cfg.refField]: bill._id, ...(exceptId ? { _id: { $ne: exceptId } } : {}) } },
        { $group: { _id: null, total: { $sum: "$amount" } } },
      ]);
      const pending = round2(bill.totalAmount - toNumber(settled[0]?.total));
      if (amount > pending + 0.001) throw new HttpError(`Only ${pending} is pending on ${cfg.refLabel} #${bill[cfg.refNumber]}`);
      ref = bill._id;
    }

    return {
      party: party._id,
      account: account._id,
      amount,
      [cfg.refField]: ref,
      [cfg.dateField]: parseDate(req.body.date),
      reference: String(req.body.reference || "").trim(),
      notes: String(req.body.notes || "").trim(),
    };
  };

  const findEntry = async (req) => {
    if (!isId(req.params.id)) throw new HttpError(`${cfg.label} not found`, 404);
    const entry = await cfg.Model.findOne({ _id: req.params.id, userId: req.userId });
    if (!entry) throw new HttpError(`${cfg.label} not found`, 404);
    return entry;
  };

  const list = async (req, res) => {
    const filter = { userId: req.userId, ...dateRange(req.query, cfg.dateField) };
    if (isId(req.query.party)) filter.party = req.query.party;
    if (isId(req.query.account)) filter.account = req.query.account;
    const rows = await cfg.Model.find(filter)
      .populate("party", "name")
      .populate("account", "name type")
      .populate(cfg.refField, cfg.refNumber)
      .sort({ [cfg.dateField]: -1, [cfg.numberField]: -1 })
      .lean();
    res.json(rows);
  };

  const create = async (req, res) => {
    const data = await readBody(req);
    const entry = await cfg.Model.create({
      ...data,
      userId: req.userId,
      source: "manual",
      [cfg.numberField]: await nextNumber(cfg.Model, req.userId, cfg.numberField),
    });
    res.status(201).json(entry);
  };

  const update = async (req, res) => {
    const entry = await findEntry(req);
    if (entry.source !== "manual") throw new HttpError(`This entry was made from a ${cfg.refLabel}. Edit that ${cfg.refLabel} instead.`);
    Object.assign(entry, await readBody(req, entry._id));
    await entry.save();
    res.json(entry);
  };

  const remove = async (req, res) => {
    const entry = await findEntry(req);
    if (entry.source !== "manual") throw new HttpError(`This entry was made from a ${cfg.refLabel}. Edit that ${cfg.refLabel} instead.`);
    await entry.deleteOne();
    res.json({ message: `${cfg.label} deleted` });
  };

  return { list, create, update, remove };
};

module.exports = { receipt: handlers("receipt"), payment: handlers("payment") };
