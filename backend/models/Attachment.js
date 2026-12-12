const mongoose = require("mongoose");

// A file attached to an entry: payment screenshot, expense invoice ... The file itself is saved in
// backend/uploads/<userId>/<fileName>; the entry stores this document's id. GET /api/attachments/:id serves it.
const attachmentSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    name: { type: String, trim: true, default: "file" },
    mimeType: { type: String, required: true },
    size: { type: Number, default: 0 },
    // Name of the file on disk, inside uploads/<userId>/
    fileName: { type: String, required: true },
  },
  { timestamps: true }
);

attachmentSchema.index({ userId: 1, createdAt: -1 });

module.exports = mongoose.models.Attachment || mongoose.model("Attachment", attachmentSchema);
