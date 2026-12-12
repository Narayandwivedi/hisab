// Sale numbering. Each sale has:
//   serialNo      running count of all sales (1, 2, 3 ...), shown in the app only, never on the invoice
//   financialYear "2026-27" (April to March, India time)
//   invoiceNumber count inside its series; GST and non-GST sales are separate series, each restarting every financial year
//   invoiceNo     the printed number: non-GST "INV-0001", GST "INV-2026-27-0001"
const Sale = require("../models/Sale");

const IST_OFFSET_MS = 330 * 60 * 1000;

const financialYearOf = (date = new Date()) => {
  const d = new Date(new Date(date).getTime() + IST_OFFSET_MS);
  const start = d.getUTCMonth() >= 3 ? d.getUTCFullYear() : d.getUTCFullYear() - 1;
  return `${start}-${String((start + 1) % 100).padStart(2, "0")}`;
};

const formatInvoiceNo = ({ isGst, financialYear, invoiceNumber }) => {
  const n = String(invoiceNumber).padStart(4, "0");
  return isGst ? `INV-${financialYear}-${n}` : `INV-${n}`;
};

const nextInvoiceNumber = async (userId, isGst, financialYear) => {
  const last = await Sale.findOne({ userId, isGst: Boolean(isGst), financialYear }).sort({ invoiceNumber: -1 }).select("invoiceNumber").lean();
  return Number(last?.invoiceNumber || 0) + 1;
};

const nextSerialNo = async (userId) => {
  const last = await Sale.findOne({ userId }).sort({ serialNo: -1 }).select("serialNo").lean();
  return Number(last?.serialNo || 0) + 1;
};

// The number fields for a sale being created (existing = null) or edited.
// An edited sale keeps its invoice number unless it moves to another series (GST switched, or date moved to another financial year).
const saleNumbers = async (userId, { isGst, saleDate }, existing = null) => {
  const financialYear = financialYearOf(saleDate);
  const sameSeries = existing && Boolean(existing.isGst) === Boolean(isGst) && existing.financialYear === financialYear;
  const invoiceNumber = sameSeries ? existing.invoiceNumber : await nextInvoiceNumber(userId, isGst, financialYear);
  const out = { financialYear, invoiceNumber, invoiceNo: formatInvoiceNo({ isGst, financialYear, invoiceNumber }) };
  if (!existing) out.serialNo = await nextSerialNo(userId);
  return out;
};

module.exports = { financialYearOf, formatInvoiceNo, nextInvoiceNumber, nextSerialNo, saleNumbers };
