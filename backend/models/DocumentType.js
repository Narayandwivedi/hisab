const mongoose = require("mongoose");

// A document type the user added on top of the standard ones (GST Documents, Agreements ...)
const documentTypeSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    name: { type: String, required: true, trim: true },
  },
  { timestamps: true }
);

documentTypeSchema.index({ userId: 1, name: 1 }, { unique: true, collation: { locale: "en", strength: 2 } });

module.exports = mongoose.models.DocumentType || mongoose.model("DocumentType", documentTypeSchema);
