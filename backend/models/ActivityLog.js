const mongoose = require("mongoose");

// One row per change to the account's data (created / edited / deleted) and per sign-in.
// Written by utils/activityLog.js; shown only in the hidden activity log (Ctrl + Space).
const activityLogSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    action: { type: String, enum: ["create", "update", "delete", "login", "login_failed", "logout"], required: true },
    // Model name of the record: Sale, Party, Expense ...
    entity: { type: String, trim: true },
    entityId: { type: String },
    // Name shown for the record (invoice no., party name ...), kept so it survives a delete
    entityName: { type: String, trim: true },
    summary: { type: String, required: true, trim: true },
    // Readable values. Edit: what changed. Create: what was filled in. Delete: everything the record held.
    changes: [{ _id: false, field: String, from: mongoose.Schema.Types.Mixed, to: mongoose.Schema.Types.Mixed }],
    // Done by the app as part of another action (e.g. receipts unlinked when their sale was deleted)
    auto: { type: Boolean, default: undefined },
    // The deleted record exactly as it was stored, so it can be put back by hand if needed
    record: { type: mongoose.Schema.Types.Mixed, default: undefined },
    ip: { type: String },
    userAgent: { type: String },
    method: { type: String },
    path: { type: String },
  },
  { timestamps: { createdAt: true, updatedAt: false }, versionKey: false }
);

activityLogSchema.index({ userId: 1, createdAt: -1 });
activityLogSchema.index({ userId: 1, entityId: 1, createdAt: -1 });

module.exports = mongoose.models.ActivityLog || mongoose.model("ActivityLog", activityLogSchema);
