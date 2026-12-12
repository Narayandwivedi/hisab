const Item = require("../models/Item");
const Party = require("../models/Party");
const Account = require("../models/Account");
const Purchase = require("../models/Purchase");
const Sale = require("../models/Sale");
const Receipt = require("../models/Receipt");
const Payment = require("../models/Payment");
const Expense = require("../models/Expense");
const AccountTransfer = require("../models/AccountTransfer");
const { oid, round2, toNumber } = require("./helpers");

const byId = (rows) => new Map(rows.map((row) => [String(row._id), row]));

// Commission work is kept apart from normal buying and selling: its cost is known exactly
// (the supplier's rate on the sale line), so it must not mix into the average cost of normal purchases.
// Normal purchases: not a supplier bill made from a commission sale. Normal sale lines: no supplier on the line.
const NORMAL_PURCHASE = { fromSale: null };
const NORMAL_LINE = { "items.agent": null };
// Sales / purchases with money received / paid at the time
const PAID_WITH_BILL = { paidAmount: { $gt: 0 } };

// Quantity and value of each item bought and sold (before tax). `lineMatch` filters the lines.
const lineTotals = (Model, userId, match = {}, lineMatch = {}) =>
  Model.aggregate([
    { $match: { userId: oid(userId), ...match } },
    { $unwind: "$items" },
    { $match: lineMatch },
    { $group: { _id: "$items.item", qty: { $sum: "$items.quantity" }, amount: { $sum: "$items.amount" } } },
  ]);

// Per item, commission / broker work: quantity, what customers were charged, what suppliers charged
const commissionTotals = (userId, match = {}) =>
  Sale.aggregate([
    { $match: { userId: oid(userId), ...match } },
    { $unwind: "$items" },
    { $match: { "items.agent": { $ne: null } } },
    { $group: { _id: "$items.item", qty: { $sum: "$items.quantity" }, price: { $sum: "$items.amount" }, cost: { $sum: "$items.costAmount" } } },
  ]);

// Per item: bought, sold, left in stock, average buying cost and profit on what was sold.
// Average cost = (opening stock x purchase rate + all purchases) / (opening stock + qty bought).
// Commission work adds its exact price and supplier cost on top.
const itemStats = async (userId) => {
  const [items, bought, sold, commission, expenses] = await Promise.all([
    Item.find({ userId }).sort({ name: 1 }).lean(),
    lineTotals(Purchase, userId, NORMAL_PURCHASE),
    lineTotals(Sale, userId, {}, NORMAL_LINE),
    commissionTotals(userId),
    // Expenses booked against a product, before GST
    sumBy(Expense, userId, "item", "amount", { item: { $ne: null } }),
  ]);
  const boughtMap = byId(bought);
  const soldMap = byId(sold);
  const commissionMap = byId(commission);
  const expenseMap = byId(expenses);

  return items.map((item) => {
    const b = boughtMap.get(String(item._id)) || { qty: 0, amount: 0 };
    const s = soldMap.get(String(item._id)) || { qty: 0, amount: 0 };
    const c = commissionMap.get(String(item._id)) || { qty: 0, price: 0, cost: 0 };
    const opening = toNumber(item.openingStock);
    const costQty = opening + b.qty;
    const costValue = opening * toNumber(item.purchaseRate) + b.amount;
    const avgCost = costQty > 0 ? costValue / costQty : toNumber(item.purchaseRate);
    const costOfSold = s.qty * avgCost + c.cost;
    const soldAmount = s.amount + c.price;
    const soldQty = s.qty + c.qty;
    const expense = toNumber(expenseMap.get(String(item._id))?.total);
    return {
      ...item,
      purchasedQty: round2(b.qty + c.qty),
      purchasedAmount: round2(b.amount + c.cost),
      soldQty: round2(soldQty),
      soldAmount: round2(soldAmount),
      // Commission work is bought and sold together, so stock is only normal buying and selling
      stock: item.trackStock ? round2(opening + b.qty - s.qty) : null,
      avgCost: Math.round(avgCost * 10000) / 10000,
      avgSaleRate: soldQty > 0 ? Math.round((soldAmount / soldQty) * 10000) / 10000 : 0,
      commission: round2(c.price - c.cost),
      costOfSold: round2(costOfSold),
      profit: round2(soldAmount - costOfSold),
      expenses: round2(expense),
      netProfit: round2(soldAmount - costOfSold - expense),
    };
  });
};

const sumBy = (Model, userId, groupField, valueField, match = {}) =>
  Model.aggregate([
    { $match: { userId: oid(userId), ...match } },
    { $group: { _id: `$${groupField}`, total: { $sum: `$${valueField}` } } },
  ]);

// Per party. balance > 0: they owe us (receivable). balance < 0: we owe them (payable).
const partyBalances = async (userId) => {
  const [parties, sales, purchases, receipts, payments, salePaid, purchasePaid] = await Promise.all([
    Party.find({ userId }).sort({ name: 1 }).lean(),
    sumBy(Sale, userId, "party", "totalAmount"),
    sumBy(Purchase, userId, "party", "totalAmount"),
    sumBy(Receipt, userId, "party", "amount"),
    sumBy(Payment, userId, "party", "amount"),
    // Received / paid with the bill itself
    sumBy(Sale, userId, "party", "paidAmount", PAID_WITH_BILL),
    sumBy(Purchase, userId, "party", "paidAmount", PAID_WITH_BILL),
  ]);
  const maps = [sales, purchases, receipts, payments, salePaid, purchasePaid].map(byId);
  const get = (map, id) => toNumber(map.get(String(id))?.total);

  return parties.map((party) => {
    const opening = party.openingBalanceType === "payable" ? -toNumber(party.openingBalance) : toNumber(party.openingBalance);
    const totals = {
      sales: get(maps[0], party._id),
      purchases: get(maps[1], party._id),
      received: get(maps[2], party._id) + get(maps[4], party._id),
      paid: get(maps[3], party._id) + get(maps[5], party._id),
    };
    const balance = opening + totals.sales - totals.received - totals.purchases + totals.paid;
    return { ...party, ...totals, opening, balance: round2(balance) };
  });
};

// Per cash / bank account: opening + money received - money paid - expenses, +/- transfers.
// Money received / paid with a sale / purchase counts too.
const accountBalances = async (userId) => {
  const [accounts, receipts, payments, expenses, transfersIn, transfersOut, salePaid, purchasePaid] = await Promise.all([
    Account.find({ userId }).sort({ isDefault: -1, name: 1 }).lean(),
    sumBy(Receipt, userId, "account", "amount"),
    sumBy(Payment, userId, "account", "amount"),
    sumBy(Expense, userId, "account", "totalAmount"),
    sumBy(AccountTransfer, userId, "toAccount", "amount"),
    sumBy(AccountTransfer, userId, "fromAccount", "amount"),
    sumBy(Sale, userId, "account", "paidAmount", PAID_WITH_BILL),
    sumBy(Purchase, userId, "account", "paidAmount", PAID_WITH_BILL),
  ]);
  const [inMap, outMap, expenseMap, tInMap, tOutMap, saleMap, purchaseMap] = [receipts, payments, expenses, transfersIn, transfersOut, salePaid, purchasePaid].map(byId);
  const get = (map, id) => toNumber(map.get(String(id))?.total);
  return accounts.map((account) => {
    const moneyIn = get(inMap, account._id) + get(tInMap, account._id) + get(saleMap, account._id);
    const moneyOut = get(outMap, account._id) + get(expenseMap, account._id) + get(tOutMap, account._id) + get(purchaseMap, account._id);
    const openingBalance = toNumber(account.openingBalance);
    return {
      ...account,
      openingBalance,
      moneyIn: round2(moneyIn),
      moneyOut: round2(moneyOut),
      balance: round2(openingBalance + moneyIn - moneyOut),
    };
  });
};

module.exports = { itemStats, partyBalances, accountBalances, lineTotals, sumBy, commissionTotals, NORMAL_PURCHASE, NORMAL_LINE, PAID_WITH_BILL };
