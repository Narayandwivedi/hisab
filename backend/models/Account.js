const mongoose = require("mongoose");

// A cash or bank account money moves through. The current balance is worked out from
// the money received / money paid entries against it.
const accountSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    name: { type: String, required: true, trim: true },
    type: { type: String, enum: ["cash", "bank", "upi"], default: "bank" },
    openingBalance: { type: Number, default: 0 },
    // Pickers start on this one
    isDefault: { type: Boolean, default: false },
    notes: { type: String, trim: true, default: "" },
  },
  { timestamps: true }
);

accountSchema.index({ userId: 1, name: 1 }, { unique: true });

module.exports = mongoose.models.Account || mongoose.model("Account", accountSchema);
