const mongoose = require("mongoose");

// Money Received: a customer paid us
const receiptSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    receiptNumber: { type: Number, required: true, min: 1 },
    receiptDate: { type: Date, default: Date.now },
    party: { type: mongoose.Schema.Types.ObjectId, ref: "Party", required: true },
    amount: { type: Number, required: true, min: 0.01 },
    account: { type: mongoose.Schema.Types.ObjectId, ref: "Account", required: true },
    // Optional: the sale invoice this money is against
    sale: { type: mongoose.Schema.Types.ObjectId, ref: "Sale", default: null },
    // manual: entered on Money Received. sale: the "received now" amount typed on a sale (changes with that sale)
    source: { type: String, enum: ["manual", "sale"], default: "manual" },
    reference: { type: String, trim: true, default: "" },
    notes: { type: String, trim: true, default: "" },
  },
  { timestamps: true }
);

receiptSchema.index({ userId: 1, receiptNumber: 1 }, { unique: true });
receiptSchema.index({ userId: 1, receiptDate: -1 });

module.exports = mongoose.models.Receipt || mongoose.model("Receipt", receiptSchema);
