const mongoose = require("mongoose");
const voucherLineSchema = require("./voucherLine");

const purchaseSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    purchaseNumber: { type: Number, required: true, min: 1 },
    purchaseDate: { type: Date, default: Date.now },
    party: { type: mongoose.Schema.Types.ObjectId, ref: "Party", required: true },
    // The supplier's own bill / order number
    supplierInvoice: { type: String, trim: true, default: "" },
    items: { type: [voucherLineSchema], default: [] },
    subtotal: { type: Number, default: 0 },
    taxAmount: { type: Number, default: 0 },
    totalAmount: { type: Number, required: true, min: 0 },
    notes: { type: String, trim: true, default: "" },
    // Optional screenshot: the supplier's bill or the payment we made
    screenshot: { type: mongoose.Schema.Types.ObjectId, ref: "Attachment", default: null },
    // Commission work: the supplier's bill made from this sale's commission lines (changes only through that sale)
    fromSale: { type: mongoose.Schema.Types.ObjectId, ref: "Sale", default: null },
  },
  { timestamps: true }
);

purchaseSchema.index({ userId: 1, purchaseNumber: 1 }, { unique: true });
purchaseSchema.index({ userId: 1, purchaseDate: -1 });

module.exports = mongoose.models.Purchase || mongoose.model("Purchase", purchaseSchema);
