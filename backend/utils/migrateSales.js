// One-time upgrade, safe to run on every start: gives sales saved before separate GST / non-GST numbering
// their GST flag, financial year, serial no and printed invoice no, then sets the sale indexes
// (dropping the old one that made invoice numbers unique across all sales).
// Old sales keep their invoice numbers, so invoices already sent stay correct.
const Sale = require("../models/Sale");
const { financialYearOf, formatInvoiceNo } = require("./saleNumbers");

const migrateSales = async () => {
  const pending = await Sale.find({
    $or: [{ isGst: { $exists: false } }, { serialNo: { $exists: false } }, { financialYear: { $exists: false } }, { invoiceNo: { $exists: false } }],
  }).select("userId isGst taxAmount saleDate createdAt serialNo financialYear invoiceNumber").sort({ saleDate: 1, createdAt: 1, _id: 1 }).lean();

  if (pending.length) {
    const lastSerial = new Map();
    const ops = [];
    for (const s of pending) {
      const user = String(s.userId);
      const set = {};
      const isGst = s.isGst !== undefined ? Boolean(s.isGst) : Number(s.taxAmount) > 0;
      if (s.isGst === undefined) set.isGst = isGst;
      const financialYear = s.financialYear || financialYearOf(s.saleDate);
      if (!s.financialYear) set.financialYear = financialYear;
      if (!s.serialNo) {
        if (!lastSerial.has(user)) {
          const last = await Sale.findOne({ userId: s.userId, serialNo: { $gt: 0 } }).sort({ serialNo: -1 }).select("serialNo").lean();
          lastSerial.set(user, Number(last?.serialNo || 0));
        }
        set.serialNo = lastSerial.get(user) + 1;
        lastSerial.set(user, set.serialNo);
      }
      set.invoiceNo = formatInvoiceNo({ isGst, financialYear, invoiceNumber: s.invoiceNumber });
      ops.push({ updateOne: { filter: { _id: s._id }, update: { $set: set } } });
    }
    await Sale.bulkWrite(ops);
    console.log(`Sale numbers: updated ${ops.length} older sale(s)`);
  }
  // Builds the new indexes and drops "userId_1_invoiceNumber_1"
  await Sale.syncIndexes();
};

module.exports = migrateSales;
