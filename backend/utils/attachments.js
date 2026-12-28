const fs = require("fs");
const path = require("path");
const Attachment = require("../models/Attachment");
const { isId } = require("./helpers");

// Fields that hold an attachment id, per kind of entry
const ATTACHMENT_FIELDS = {
  expense: ["screenshot", "invoiceFile"],
  purchase: ["screenshot", "invoiceFile"],
  sale: ["paymentScreenshot"],
};

// What lists send about a file (never its bytes)
const FILE_SELECT = "name mimeType size";

// The user's own attachment id sent by the form, or null (none chosen / removed / not theirs)
const readAttachment = async (userId, value) => {
  if (!isId(value)) return null;
  const found = await Attachment.findOne({ _id: value, userId }).select("_id").lean();
  return found ? found._id : null;
};

// Reads every attachment field of a kind from the request body
const readAttachments = async (kind, userId, body) => {
  const out = {};
  for (const field of ATTACHMENT_FIELDS[kind]) out[field] = await readAttachment(userId, body[field]);
  return out;
};

const idsOf = (kind, doc) => ATTACHMENT_FIELDS[kind].map((f) => doc?.[f]).filter(Boolean).map(String);

// Deletes files the entry no longer points to (replaced, removed, or the entry was deleted: after = null)
const dropUnused = async (userId, beforeIds, after = null) => {
  const keep = new Set(after || []);
  const gone = beforeIds.filter((id) => !keep.has(id));
  if (!gone.length) return;
  const files = await Attachment.find({ userId, _id: { $in: gone } }).select("fileName").lean();
  await Attachment.deleteMany({ userId, _id: { $in: gone } });
  // Remove them from the uploads folder too (a file already missing is fine)
  const dir = path.join(__dirname, "..", "uploads", String(userId));
  await Promise.all(files.map((f) => fs.promises.unlink(path.join(dir, path.basename(f.fileName))).catch(() => {})));
};

module.exports = { ATTACHMENT_FIELDS, FILE_SELECT, readAttachments, idsOf, dropUnused };
