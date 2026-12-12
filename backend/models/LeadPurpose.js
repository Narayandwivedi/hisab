const mongoose = require("mongoose");

// What a lead came for: API services, website, software ... (the user keeps this list)
const leadPurposeSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    name: { type: String, required: true, trim: true },
  },
  { timestamps: true }
);

leadPurposeSchema.index({ userId: 1, name: 1 }, { unique: true, collation: { locale: "en", strength: 2 } });

module.exports = mongoose.models.LeadPurpose || mongoose.model("LeadPurpose", leadPurposeSchema);
