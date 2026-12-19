const mongoose = require("mongoose");

const partySchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    name: { type: String, required: true, trim: true },
    // customer: we sell to them. supplier: we buy from them (e.g. the API provider). both: either way.
    type: { type: String, enum: ["customer", "supplier", "both"], default: "customer" },
    // Who to talk to at a company (used on quotations)
    contactPerson: { type: String, trim: true, default: "" },
    mobile: { type: String, trim: true, default: "" },
    email: { type: String, trim: true, lowercase: true, default: "" },
    // Address line (building, street, area). City, state and PIN are kept apart: a GST sale needs the state.
    address: { type: String, trim: true, default: "" },
    city: { type: String, trim: true, default: "" },
    // GST state code, e.g. "27" for Maharashtra (see utils/gstStates.js)
    state: { type: String, trim: true, default: "" },
    pincode: { type: String, trim: true, default: "" },
    gstin: { type: String, trim: true, uppercase: true, default: "" },
    // Balance carried in from before: receivable = they owe us, payable = we owe them
    openingBalance: { type: Number, default: 0, min: 0 },
    openingBalanceType: { type: String, enum: ["receivable", "payable"], default: "receivable" },
  },
  { timestamps: true }
);

partySchema.index({ userId: 1, name: 1 }, { unique: true });

module.exports = mongoose.models.Party || mongoose.model("Party", partySchema);
