const mongoose = require("mongoose");

// Money Paid: we paid a supplier (e.g. the API provider)
const paymentSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    paymentNumber: { type: Number, required: true, min: 1 },
    paymentDate: { type: Date, default: Date.now },
    party: { type: mongoose.Schema.Types.ObjectId, ref: "Party", required: true },
    amount: { type: Number, required: true, min: 0.01 },
    account: { type: mongoose.Schema.Types.ObjectId, ref: "Account", required: true },
    // Optional: the purchase bill this money is against
    purchase: { type: mongoose.Schema.Types.ObjectId, ref: "Purchase", default: null },
    // manual: entered on Money Paid. purchase: the "paid now" amount typed on a purchase (changes with that purchase)
    source: { type: String, enum: ["manual", "purchase"], default: "manual" },
    reference: { type: String, trim: true, default: "" },
    notes: { type: String, trim: true, default: "" },
  },
  { timestamps: true }
);

paymentSchema.index({ userId: 1, paymentNumber: 1 }, { unique: true });
paymentSchema.index({ userId: 1, paymentDate: -1 });

module.exports = mongoose.models.Payment || mongoose.model("Payment", paymentSchema);
