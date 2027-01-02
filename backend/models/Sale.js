const mongoose = require("mongoose");
const voucherLineSchema = require("./voucherLine");

const saleSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    // Running count of all sales (1, 2, 3 ...): shown in the app, never printed on the invoice
    serialNo: { type: Number, required: true, min: 1 },
    // "2026-27" (April to March). GST and non-GST sales each number from 1 again every financial year.
    financialYear: { type: String, required: true },
    // Count inside its series (GST or not, per financial year)
    invoiceNumber: { type: Number, required: true, min: 1 },
    // Printed number: non-GST "INV-0001", GST "INV-2026-27-0001" (see utils/saleNumbers.js)
    invoiceNo: { type: String, required: true },
    saleDate: { type: Date, default: Date.now },
    party: { type: mongoose.Schema.Types.ObjectId, ref: "Party", required: true },
    // GST sale: lines carry GST and the invoice is a tax invoice. Not GST: no tax on any line.
    isGst: { type: Boolean, default: false },
    // Customer's GSTIN as it was when the sale was billed (printed on the invoice)
    partyGstin: { type: String, trim: true, uppercase: true, default: "" },
    // GST sale: where the service is supplied, as a GST state code (the customer's state), and the
    // tax split it gives. Same state as the business: CGST + SGST. Another state: IGST.
    placeOfSupply: { type: String, trim: true, default: "" },
    interState: { type: Boolean, default: false },
    cgst: { type: Number, default: 0 },
    sgst: { type: Number, default: 0 },
    igst: { type: Number, default: 0 },
    // The customer's address as billed (kept so later edits to the party don't change old invoices)
    billingAddress: {
      address: { type: String, trim: true, default: "" },
      city: { type: String, trim: true, default: "" },
      state: { type: String, trim: true, default: "" },
      pincode: { type: String, trim: true, default: "" },
    },
    items: { type: [voucherLineSchema], default: [] },
    subtotal: { type: Number, default: 0 },
    taxAmount: { type: Number, default: 0 },
    totalAmount: { type: Number, required: true, min: 0 },
    // Money that moved when the bill was made, kept on the bill itself (no separate Received / Paid entry).
    // Can be more than the total: the extra is an advance and stays in the party's balance.
    paidAmount: { type: Number, default: 0, min: 0 },
    // Cash / bank account it went through (null when nothing was paid)
    account: { type: mongoose.Schema.Types.ObjectId, ref: "Account", default: null },
    notes: { type: String, trim: true, default: "" },
    // Print the bank details and UPI QR on the invoice
    showBankDetails: { type: Boolean, default: true },
    // Optional screenshot of the payment the customer made
    paymentScreenshot: { type: mongoose.Schema.Types.ObjectId, ref: "Attachment", default: null },
  },
  // Indexes are built by utils/migrateSales.js once older sales have their new number fields
  { timestamps: true, autoIndex: false }
);

saleSchema.index({ userId: 1, serialNo: 1 }, { unique: true });
saleSchema.index({ userId: 1, isGst: 1, financialYear: 1, invoiceNumber: 1 }, { unique: true });
saleSchema.index({ userId: 1, saleDate: -1 });

module.exports = mongoose.models.Sale || mongoose.model("Sale", saleSchema);
