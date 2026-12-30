const Party = require("../models/Party");
const Account = require("../models/Account");
const Purchase = require("../models/Purchase");
const Sale = require("../models/Sale");
const Receipt = require("../models/Receipt");
const Payment = require("../models/Payment");
const Expense = require("../models/Expense");
const AccountTransfer = require("../models/AccountTransfer");
const { purchaseLabel, HttpError, toNumber, round2, isId, oid, dateRange } = require("../utils/helpers");
const { itemStats, partyBalances, accountBalances, lineTotals, commissionTotals, NORMAL_PURCHASE, NORMAL_LINE } = require("../utils/balances");

const sumField = async (Model, userId, match, field) => {
  const rows = await Model.aggregate([{ $match: { userId: oid(userId), ...match } }, { $group: { _id: null, total: { $sum: `$${field}` } } }]);
  return round2(rows[0]?.total);
};

// GET /api/reports/summary?from=&to= : the dashboard
const summary = async (req, res) => {
  const { userId } = req;
  const expenseMatch = { userId: oid(userId), ...dateRange(req.query, "expenseDate") };
  const [items, parties, accounts, sales, purchases, received, paid, soldLines, boughtLines, expenseByType, expenseByItem, commissionLines] = await Promise.all([
    itemStats(userId),
    partyBalances(userId),
    accountBalances(userId),
    sumField(Sale, userId, dateRange(req.query, "saleDate"), "totalAmount"),
    sumField(Purchase, userId, dateRange(req.query, "purchaseDate"), "totalAmount"),
    // Received / paid: separate entries plus what came with the sales / purchases
    Promise.all([
      sumField(Receipt, userId, dateRange(req.query, "receiptDate"), "amount"),
      sumField(Sale, userId, dateRange(req.query, "saleDate"), "paidAmount"),
    ]).then(([a, b]) => round2(a + b)),
    Promise.all([
      sumField(Payment, userId, dateRange(req.query, "paymentDate"), "amount"),
      sumField(Purchase, userId, dateRange(req.query, "purchaseDate"), "paidAmount"),
    ]).then(([a, b]) => round2(a + b)),
    lineTotals(Sale, userId, dateRange(req.query, "saleDate"), NORMAL_LINE),
    lineTotals(Purchase, userId, { ...NORMAL_PURCHASE, ...dateRange(req.query, "purchaseDate") }),
    Expense.aggregate([
      { $match: expenseMatch },
      { $group: { _id: "$expenseType", amount: { $sum: "$amount" }, total: { $sum: "$totalAmount" }, count: { $sum: 1 } } },
      { $lookup: { from: "expensetypes", localField: "_id", foreignField: "_id", as: "type" } },
      { $sort: { total: -1 } },
    ]),
    Expense.aggregate([
      { $match: { ...expenseMatch, item: { $ne: null } } },
      { $group: { _id: "$item", amount: { $sum: "$amount" } } },
    ]),
    commissionTotals(userId, dateRange(req.query, "saleDate")),
  ]);
  const commissionMap = new Map(commissionLines.map((c) => [String(c._id), c]));
  const itemExpenseMap = new Map(expenseByItem.map((e) => [String(e._id), e.amount]));
  // Profit counts expenses before GST, the same way sales are counted before GST
  const expenseAmount = round2(expenseByType.reduce((s, e) => s + e.amount, 0));
  const expenseTotal = round2(expenseByType.reduce((s, e) => s + e.total, 0));

  // Profit on what was sold in the period, at each item's average buying cost; commission work at its exact supplier cost
  const boughtMap = new Map(boughtLines.map((l) => [String(l._id), l]));
  const soldMap = new Map(soldLines.map((l) => [String(l._id), l]));
  let saleValue = 0;
  let costOfSold = 0;
  const itemRows = items.map((item) => {
    const s = soldMap.get(String(item._id)) || { qty: 0, amount: 0 };
    const b = boughtMap.get(String(item._id)) || { qty: 0, amount: 0 };
    const j = commissionMap.get(String(item._id)) || { qty: 0, price: 0, cost: 0 };
    const cost = s.qty * toNumber(item.avgCost) + j.cost;
    const soldAmount = s.amount + j.price;
    saleValue += soldAmount;
    costOfSold += cost;
    return {
      _id: item._id,
      name: item.name,
      unit: item.unit,
      type: item.type,
      trackStock: item.trackStock,
      stock: item.stock,
      avgCost: item.avgCost,
      periodBoughtQty: round2(b.qty + j.qty),
      periodBoughtAmount: round2(b.amount + j.cost),
      periodSoldQty: round2(s.qty + j.qty),
      periodSoldAmount: round2(soldAmount),
      periodCommission: round2(j.price - j.cost),
      periodProfit: round2(soldAmount - cost),
      periodExpenses: round2(itemExpenseMap.get(String(item._id))),
      periodNetProfit: round2(soldAmount - cost - toNumber(itemExpenseMap.get(String(item._id)))),
    };
  });

  res.json({
    totals: {
      sales,
      purchases,
      received,
      paid,
      saleValue: round2(saleValue),
      costOfSold: round2(costOfSold),
      grossProfit: round2(saleValue - costOfSold),
      expenses: expenseAmount,
      expensesWithGst: expenseTotal,
      netProfit: round2(saleValue - costOfSold - expenseAmount),
      commissionQty: round2(commissionLines.reduce((n, c) => n + c.qty, 0)),
      commission: round2(commissionLines.reduce((n, c) => n + c.price - c.cost, 0)),
    },
    expensesByType: expenseByType.map((e) => ({ _id: e._id, name: e.type[0]?.name || "Unknown", amount: round2(e.amount), total: round2(e.total), count: e.count })),
    receivable: round2(parties.filter((p) => p.balance > 0).reduce((s, p) => s + p.balance, 0)),
    payable: round2(parties.filter((p) => p.balance < 0).reduce((s, p) => s - p.balance, 0)),
    cashInHand: round2(accounts.reduce((s, a) => s + a.balance, 0)),
    accounts,
    items: itemRows,
    topReceivables: parties.filter((p) => p.balance > 0).sort((a, b) => b.balance - a.balance).slice(0, 5),
    topPayables: parties.filter((p) => p.balance < 0).sort((a, b) => a.balance - b.balance).slice(0, 5),
  });
};

// Money that came with a bill sits right after that bill on the same day
const AFTER_BILL = new Set(["saleReceipt", "purchasePayment"]);

// GET /api/reports/party/:id : every entry with the party, running balance (+ they owe us, - we owe them)
const partyLedger = async (req, res) => {
  if (!isId(req.params.id)) throw new HttpError("Party not found", 404);
  const party = await Party.findOne({ _id: req.params.id, userId: req.userId }).lean();
  if (!party) throw new HttpError("Party not found", 404);
  const filter = { userId: req.userId, party: party._id };

  const [sales, purchases, receipts, payments] = await Promise.all([
    Sale.find(filter).populate("account", "name").lean(),
    Purchase.find(filter).populate("account", "name").lean(),
    Receipt.find(filter).populate("account", "name").lean(),
    Payment.find(filter).populate("account", "name").lean(),
  ]);

  const rows = [
    ...sales.map((v) => ({ _id: v._id, kind: "sale", date: v.saleDate, number: v.invoiceNumber, label: v.invoiceNo, detail: v.items.map((l) => `${l.itemName}${l.vehicleNo ? ` (${l.vehicleNo})` : ""} × ${l.quantity}`).join(", "), debit: v.totalAmount, credit: 0 })),
    // Received with the sale: right after the sale itself
    ...sales.filter((v) => v.paidAmount > 0).map((v) => ({ _id: v._id, kind: "saleReceipt", date: v.saleDate, label: v.invoiceNo, detail: `Received with sale in ${v.account?.name || "account"}`, debit: 0, credit: v.paidAmount })),
    ...purchases.filter((v) => v.paidAmount > 0).map((v) => ({ _id: v._id, kind: "purchasePayment", date: v.purchaseDate, label: v.supplierInvoice ? `Bill ${v.supplierInvoice}` : "", detail: `Paid with purchase from ${v.account?.name || "account"}`, debit: v.paidAmount, credit: 0 })),
    ...payments.map((v) => ({ _id: v._id, kind: "payment", date: v.paymentDate, number: v.paymentNumber, detail: `Paid from ${v.account?.name || "account"}${v.notes ? ` · ${v.notes}` : ""}`, debit: v.amount, credit: 0 })),
    ...purchases.map((v) => ({ _id: v._id, kind: "purchase", date: v.purchaseDate, label: v.supplierInvoice ? `Bill ${v.supplierInvoice}` : "", detail: v.items.map((l) => `${l.itemName}${l.vehicleNo ? ` (${l.vehicleNo})` : ""} × ${l.quantity}`).join(", "), debit: 0, credit: v.totalAmount })),
    ...receipts.map((v) => ({ _id: v._id, kind: "receipt", date: v.receiptDate, number: v.receiptNumber, detail: `Received in ${v.account?.name || "account"}${v.notes ? ` · ${v.notes}` : ""}`, debit: 0, credit: v.amount })),
  ].sort((a, b) => new Date(a.date) - new Date(b.date) || AFTER_BILL.has(a.kind) - AFTER_BILL.has(b.kind));

  let balance = party.openingBalanceType === "payable" ? -toNumber(party.openingBalance) : toNumber(party.openingBalance);
  const opening = balance;
  for (const row of rows) {
    balance = round2(balance + row.debit - row.credit);
    row.balance = balance;
  }
  res.json({ party, opening, closing: balance, rows });
};

// GET /api/reports/account/:id?from=&to= : money in and out of a cash / bank account,
// oldest first with the balance after each entry. `opening` is the balance before `from`.
const accountLedger = async (req, res) => {
  if (!isId(req.params.id)) throw new HttpError("Account not found", 404);
  const account = await Account.findOne({ _id: req.params.id, userId: req.userId }).lean();
  if (!account) throw new HttpError("Account not found", 404);
  const filter = { userId: req.userId, account: account._id };
  const [sales, purchases, receipts, payments, expenses, transfers] = await Promise.all([
    Sale.find({ ...filter, paidAmount: { $gt: 0 } }).populate("party", "name").lean(),
    Purchase.find({ ...filter, paidAmount: { $gt: 0 } }).populate("party", "name").lean(),
    Receipt.find(filter).populate("party", "name").populate("sale", "invoiceNo").lean(),
    Payment.find(filter).populate("party", "name").populate("purchase", "supplierInvoice purchaseDate").lean(),
    Expense.find(filter).populate("expenseType", "name").lean(),
    AccountTransfer.find({ userId: req.userId, $or: [{ fromAccount: account._id }, { toAccount: account._id }] })
      .populate("fromAccount", "name").populate("toAccount", "name").lean(),
  ]);

  const all = [
    ...sales.map((v) => ({
      _id: v._id, kind: "sale", date: v.saleDate, createdAt: v.createdAt, number: v.invoiceNo,
      party: v.party?.name || "",
      notes: [`Received with sale (bill ${v.totalAmount.toLocaleString("en-IN")})`, v.notes].filter(Boolean).join(" · "),
      moneyIn: v.paidAmount, moneyOut: 0,
    })),
    ...purchases.map((v) => ({
      _id: v._id, kind: "purchase", date: v.purchaseDate, createdAt: v.createdAt, number: v.supplierInvoice ? `Bill ${v.supplierInvoice}` : null,
      party: v.party?.name || "",
      notes: [`Paid with purchase (bill ${v.totalAmount.toLocaleString("en-IN")})`, v.notes].filter(Boolean).join(" · "),
      moneyIn: 0, moneyOut: v.paidAmount,
    })),
    ...receipts.map((v) => ({
      _id: v._id, kind: "receipt", date: v.receiptDate, createdAt: v.createdAt, number: v.receiptNumber,
      party: v.party?.name || "",
      notes: [v.sale?.invoiceNo ? `Against sale ${v.sale.invoiceNo}` : "", v.reference, v.notes].filter(Boolean).join(" · "),
      moneyIn: v.amount, moneyOut: 0,
    })),
    ...payments.map((v) => ({
      _id: v._id, kind: "payment", date: v.paymentDate, createdAt: v.createdAt, number: v.paymentNumber,
      party: v.party?.name || "",
      notes: [v.purchase ? `Against ${purchaseLabel(v.purchase)}` : "", v.reference, v.notes].filter(Boolean).join(" · "),
      moneyIn: 0, moneyOut: v.amount,
    })),
    ...expenses.map((v) => ({
      _id: v._id, kind: "expense", date: v.expenseDate, createdAt: v.createdAt, number: v.expenseNumber,
      party: v.paidTo || v.expenseType?.name || "",
      notes: [v.paidTo ? v.expenseType?.name : "", v.reference, v.notes].filter(Boolean).join(" · "),
      moneyIn: 0, moneyOut: v.totalAmount,
    })),
    ...transfers.map((v) => {
      const out = String(v.fromAccount?._id) === String(account._id);
      return {
        _id: v._id, kind: "transfer", date: v.transferDate, createdAt: v.createdAt, number: null,
        party: out ? `To ${v.toAccount?.name || "account"}` : `From ${v.fromAccount?.name || "account"}`,
        notes: v.notes,
        moneyIn: out ? 0 : v.amount, moneyOut: out ? v.amount : 0,
      };
    }),
  ].sort((a, b) => new Date(a.date) - new Date(b.date) || new Date(a.createdAt) - new Date(b.createdAt));

  const range = dateRange(req.query, "date").date || {};
  let balance = toNumber(account.openingBalance);
  let opening = balance;
  let moneyIn = 0;
  let moneyOut = 0;
  const rows = [];
  for (const row of all) {
    const date = new Date(row.date);
    if (range.$lte && date > range.$lte) break;
    balance = round2(balance + row.moneyIn - row.moneyOut);
    if (range.$gte && date < range.$gte) {
      opening = balance;
      continue;
    }
    moneyIn += row.moneyIn;
    moneyOut += row.moneyOut;
    rows.push({ ...row, balance });
  }

  res.json({
    account,
    opening: round2(opening),
    moneyIn: round2(moneyIn),
    moneyOut: round2(moneyOut),
    closing: round2(opening + moneyIn - moneyOut),
    rows,
  });
};

module.exports = { summary, partyLedger, accountLedger };
