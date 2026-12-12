// One-time upgrade, safe to run on every start.
// Money received / paid at the time of a sale / purchase used to be saved as a separate Money Received /
// Money Paid entry (source "sale" / "purchase"). It is now kept on the bill itself (paidAmount + account),
// so those entries are moved onto their bill and removed. Entries made by hand are not touched.
const Sale = require("../models/Sale");
const Purchase = require("../models/Purchase");
const Receipt = require("../models/Receipt");
const Payment = require("../models/Payment");

const move = async (Money, Bill, refField, label) => {
  const rows = await Money.find({ source: { $ne: "manual" } }).lean();
  if (!rows.length) return;
  let moved = 0;
  for (const row of rows) {
    if (row[refField]) {
      const bill = await Bill.findOne({ _id: row[refField], userId: row.userId }).select("paidAmount").lean();
      if (bill) {
        await Bill.updateOne(
          { _id: bill._id },
          { $set: { paidAmount: Math.round((Number(bill.paidAmount || 0) + row.amount) * 100) / 100, account: row.account } }
        );
        await Money.deleteOne({ _id: row._id });
        moved += 1;
        continue;
      }
    }
    // Its bill is gone: keep the money as an ordinary entry
    await Money.updateOne({ _id: row._id }, { $set: { source: "manual" } });
  }
  console.log(`Paid with bill: moved ${moved} ${label} entr${moved === 1 ? "y" : "ies"} onto their bills`);
};

const migratePaidWithBill = async () => {
  await move(Receipt, Sale, "sale", "money received");
  await move(Payment, Purchase, "purchase", "money paid");
};

module.exports = migratePaidWithBill;
