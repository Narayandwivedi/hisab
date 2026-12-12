const mongoose = require("mongoose");

// Someone who asked about our services.
// lead: still being followed up. converted: became a customer (party). opportunity: not now, kept for future business.
const leadSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    name: { type: String, required: true, trim: true },
    company: { type: String, trim: true, default: "" },
    mobile: { type: String, trim: true, default: "" },
    email: { type: String, trim: true, lowercase: true, default: "" },
    city: { type: String, trim: true, default: "" },
    purpose: { type: mongoose.Schema.Types.ObjectId, ref: "LeadPurpose", default: null },
    notes: { type: String, trim: true, default: "" },
    leadDate: { type: Date, default: Date.now },
    status: { type: String, enum: ["lead", "converted", "opportunity"], default: "lead" },
    // When it last moved to its current status
    statusDate: { type: Date, default: Date.now },
    // When to contact them again (mostly for opportunities)
    followUpDate: { type: Date, default: null },
    // The customer it became, or the existing customer it was made from
    party: { type: mongoose.Schema.Types.ObjectId, ref: "Party", default: null },
  },
  { timestamps: true }
);

leadSchema.index({ userId: 1, status: 1, leadDate: -1 });

module.exports = mongoose.models.Lead || mongoose.model("Lead", leadSchema);
