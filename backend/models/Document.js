const mongoose = require("mongoose");

// A document kept in Document Management: GST certificate, agreement, RC copy ...
// The file is saved in backend/uploads/<userId>/documents/<fileName> (a random name); only its owner can open it,
// unless they create a share link: a random token that works until shareExpiresAt.
const documentSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    name: { type: String, required: true, trim: true },
    // "GST Documents", "Agreements" ... or a custom type
    type: { type: String, required: true, trim: true },
    description: { type: String, trim: true, default: "" },
    // pdf | jpg | png | doc | docx
    format: { type: String, required: true },
    mimeType: { type: String, required: true },
    size: { type: Number, default: 0 },
    // The name it had on the uploader's device
    originalName: { type: String, trim: true, default: "" },
    // Name on disk, inside uploads/<userId>/documents/
    fileName: { type: String, required: true },
    shareToken: { type: String, default: null },
    shareExpiresAt: { type: Date, default: null },
  },
  // createdAt is the upload date
  { timestamps: true }
);

documentSchema.index({ userId: 1, createdAt: -1 });
documentSchema.index({ shareToken: 1 }, { unique: true, partialFilterExpression: { shareToken: { $type: "string" } } });

module.exports = mongoose.models.Document || mongoose.model("Document", documentSchema);
