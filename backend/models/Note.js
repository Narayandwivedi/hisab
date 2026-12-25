const mongoose = require("mongoose");

// A saved note, e.g. "IDSPay login credential". Each "label : value" line in `body`
// shows with its own copy button. Not in the activity log on purpose: notes hold passwords.
const noteSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
    title: { type: String, required: true, trim: true },
    body: { type: String, default: "" },
    pinned: { type: Boolean, default: false },
  },
  { timestamps: true }
);

module.exports = mongoose.models.Note || mongoose.model("Note", noteSchema);
