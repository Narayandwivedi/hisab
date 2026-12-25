// Document Management: upload, list, view / download, edit details, delete, and share links for WhatsApp.
// Files live in backend/uploads/<userId>/documents/ under random names and are served only to their owner,
// or to anyone holding a share link until it expires or is stopped.
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const multer = require("multer");
const Document = require("../models/Document");
const DocumentType = require("../models/DocumentType");
const { HttpError, isId, oid, dateRange } = require("../utils/helpers");

const STANDARD_TYPES = ["GST Documents", "Business Documents", "Customer Documents", "Vehicle Documents", "Agreements", "Invoices", "Quotations", "Other Documents"];
const MAX_MB = 10;
const MAX_FILES = 10;
const SHARE_DAYS = [1, 7, 30];

// What can be uploaded: by extension, with the content type it is served as and the bytes it must start with
const FORMATS = {
  pdf: { mime: "application/pdf", magic: [[0x25, 0x50, 0x44, 0x46]] },
  jpg: { mime: "image/jpeg", magic: [[0xff, 0xd8, 0xff]] },
  png: { mime: "image/png", magic: [[0x89, 0x50, 0x4e, 0x47]] },
  doc: { mime: "application/msword", magic: [[0xd0, 0xcf, 0x11, 0xe0]] },
  docx: { mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", magic: [[0x50, 0x4b, 0x03, 0x04]] },
};
const EXTENSIONS = { ".pdf": "pdf", ".jpg": "jpg", ".jpeg": "jpg", ".png": "png", ".doc": "doc", ".docx": "docx" };
const formatOf = (file) => EXTENSIONS[path.extname(String(file.originalname || "")).toLowerCase()];

const docDir = (userId) => path.join(__dirname, "..", "uploads", String(userId), "documents");
const filePath = (doc) => path.join(docDir(doc.userId), path.basename(doc.fileName));
const removeFile = (full) => fs.promises.unlink(full).catch(() => {});

const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    const dir = docDir(req.userId);
    fs.mkdir(dir, { recursive: true }, (err) => cb(err, dir));
  },
  filename: (req, file, cb) => cb(null, `${Date.now()}-${crypto.randomBytes(8).toString("hex")}.${formatOf(file)}`),
});

const multerUpload = multer({
  storage,
  limits: { fileSize: MAX_MB * 1024 * 1024, files: MAX_FILES, fields: 20 },
  fileFilter: (req, file, cb) => {
    if (formatOf(file)) return cb(null, true);
    cb(new HttpError(`"${file.originalname}" is not allowed. Upload PDF, JPG, PNG, DOC or DOCX files.`));
  },
}).array("files", MAX_FILES);

// Runs multer and turns its errors into clear messages
const receiveFiles = (req, res, next) => multerUpload(req, res, (err) => {
  if (!err) return next();
  if (err.code === "LIMIT_FILE_SIZE") return next(new HttpError(`A file is too big. Each file must be under ${MAX_MB} MB.`));
  if (err.code === "LIMIT_FILE_COUNT" || err.code === "LIMIT_UNEXPECTED_FILE") return next(new HttpError(`Upload at most ${MAX_FILES} files at a time.`));
  next(err instanceof HttpError ? err : new HttpError(err.message || "Upload failed"));
});

// The file really is what its extension says (a renamed .exe is not a PDF)
const looksRight = async (full, format) => {
  const handle = await fs.promises.open(full, "r");
  try {
    const { buffer } = await handle.read(Buffer.alloc(8), 0, 8, 0);
    return FORMATS[format].magic.some((sig) => sig.every((byte, i) => buffer[i] === byte));
  } finally {
    await handle.close();
  }
};

/* ---------- Types ---------- */

const allTypes = async (userId) => {
  const custom = await DocumentType.find({ userId }).sort({ name: 1 }).lean();
  return { standard: STANDARD_TYPES, custom: custom.map((t) => ({ _id: t._id, name: t.name })) };
};

const readType = async (userId, value) => {
  const type = String(value || "").trim();
  if (!type) throw new HttpError("Choose the document type");
  const standard = STANDARD_TYPES.find((t) => t.toLowerCase() === type.toLowerCase());
  if (standard) return standard;
  const custom = await DocumentType.findOne({ userId, name: type }).collation({ locale: "en", strength: 2 }).lean();
  if (!custom) throw new HttpError(`"${type}" is not a document type. Add it as a new type first.`);
  return custom.name;
};

const listTypes = async (req, res) => {
  const [types, counts] = await Promise.all([
    allTypes(req.userId),
    Document.aggregate([{ $match: { userId: oid(req.userId) } }, { $group: { _id: "$type", count: { $sum: 1 } } }]),
  ]);
  res.json({ ...types, counts: Object.fromEntries(counts.map((c) => [c._id, c.count])) });
};

const addType = async (req, res) => {
  const name = String(req.body?.name || "").trim().replace(/\s+/g, " ");
  if (!name) throw new HttpError("Enter the type name");
  if (name.length > 60) throw new HttpError("Keep the type name under 60 characters");
  if (STANDARD_TYPES.some((t) => t.toLowerCase() === name.toLowerCase())) throw new HttpError(`"${name}" is already a type`);
  const type = await DocumentType.create({ userId: req.userId, name }).catch((e) => {
    if (e.code === 11000) throw new HttpError(`"${name}" is already a type`, 409);
    throw e;
  });
  res.status(201).json({ _id: type._id, name: type.name });
};

const removeType = async (req, res) => {
  if (!isId(req.params.id)) throw new HttpError("Type not found", 404);
  const type = await DocumentType.findOne({ _id: req.params.id, userId: req.userId });
  if (!type) throw new HttpError("Type not found", 404);
  const used = await Document.countDocuments({ userId: req.userId, type: type.name });
  if (used) throw new HttpError(`${used} document${used === 1 ? " uses" : "s use"} "${type.name}". Move them to another type first.`);
  await type.deleteOne();
  res.json({ message: "Type deleted" });
};

/* ---------- Documents ---------- */

// What the app sees of a document (never the file name on disk or the share token)
const publicDoc = (d) => ({
  _id: d._id, name: d.name, type: d.type, description: d.description, format: d.format, mimeType: d.mimeType,
  size: d.size, originalName: d.originalName, createdAt: d.createdAt, updatedAt: d.updatedAt,
  shareExpiresAt: d.shareToken && d.shareExpiresAt > new Date() ? d.shareExpiresAt : null,
});

const findDoc = async (req) => {
  if (!isId(req.params.id)) throw new HttpError("Document not found", 404);
  const doc = await Document.findOne({ _id: req.params.id, userId: req.userId });
  if (!doc) throw new HttpError("Document not found", 404);
  return doc;
};

const list = async (req, res) => {
  const filter = { userId: oid(req.userId), ...dateRange(req.query, "createdAt") };
  if (req.query.type) filter.type = String(req.query.type);
  const docs = await Document.find(filter).sort({ createdAt: -1 }).lean();
  res.json(docs.map(publicDoc));
};

// POST /api/documents (multipart): files[], type, description, names (JSON list, one per file)
const upload = async (req, res) => {
  const files = req.files || [];
  const cleanUp = () => Promise.all(files.map((f) => removeFile(f.path)));
  try {
    if (!files.length) throw new HttpError("Choose at least one file to upload");
    const type = await readType(req.userId, req.body.type);
    const description = String(req.body.description || "").trim().slice(0, 1000);
    let names = [];
    try { names = JSON.parse(req.body.names || "[]"); } catch { names = []; }
    for (const f of files) {
      if (!(await looksRight(f.path, formatOf(f)))) throw new HttpError(`"${f.originalname}" is not a real ${formatOf(f).toUpperCase()} file`);
    }
    const docs = await Document.insertMany(files.map((f, i) => {
      const format = formatOf(f);
      const fallback = path.basename(f.originalname, path.extname(f.originalname));
      return {
        userId: req.userId,
        name: (String(names[i] || "").trim() || fallback || "Document").slice(0, 150),
        type,
        description,
        format,
        mimeType: FORMATS[format].mime,
        size: f.size,
        originalName: String(f.originalname || "").slice(0, 200),
        fileName: f.filename,
      };
    }));
    res.status(201).json(docs.map(publicDoc));
  } catch (err) {
    await cleanUp();
    throw err;
  }
};

const update = async (req, res) => {
  const doc = await findDoc(req);
  const name = String(req.body?.name ?? doc.name).trim();
  if (!name) throw new HttpError("Enter the document name");
  doc.name = name.slice(0, 150);
  if (req.body?.type !== undefined) doc.type = await readType(req.userId, req.body.type);
  if (req.body?.description !== undefined) doc.description = String(req.body.description || "").trim().slice(0, 1000);
  await doc.save();
  res.json(publicDoc(doc));
};

const remove = async (req, res) => {
  const doc = await findDoc(req);
  await doc.deleteOne();
  await removeFile(filePath(doc));
  res.json({ message: "Document deleted" });
};

// Download name: the document's name with the right extension
const downloadName = (doc) => {
  const base = String(doc.name || "document").replace(/[\\/:*?"<>|]+/g, "_").trim() || "document";
  return base.toLowerCase().endsWith(`.${doc.format}`) ? base : `${base}.${doc.format}`;
};

const sendFile = (res, doc, download) => {
  const full = filePath(doc);
  if (!fs.existsSync(full)) throw new HttpError("The file is missing from the uploads folder", 404);
  const name = downloadName(doc);
  // Word files can't be shown in a browser, so they always download
  const inline = !download && ["pdf", "jpg", "png"].includes(doc.format);
  res.setHeader("Content-Type", doc.mimeType);
  res.setHeader("Content-Disposition", `${inline ? "inline" : "attachment"}; filename="${name.replace(/[^\x20-\x7e]/g, "_")}"; filename*=UTF-8''${encodeURIComponent(name)}`);
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Cache-Control", "private, no-store");
  res.sendFile(full);
};

// GET /api/documents/:id/file (?download=1 to save it)
const file = async (req, res) => {
  const doc = await findDoc(req);
  sendFile(res, doc, Boolean(req.query.download));
};

// POST /api/documents/:id/share { days: 1 | 7 | 30 } : a link anyone can open until it expires.
// Asking again keeps the same link and moves its expiry.
const share = async (req, res) => {
  const doc = await findDoc(req);
  const days = SHARE_DAYS.includes(Number(req.body?.days)) ? Number(req.body.days) : 7;
  if (!doc.shareToken || !(doc.shareExpiresAt > new Date())) doc.shareToken = crypto.randomBytes(24).toString("base64url");
  doc.shareExpiresAt = new Date(Date.now() + days * 24 * 60 * 60 * 1000);
  await doc.save();
  res.json({ token: doc.shareToken, expiresAt: doc.shareExpiresAt, path: `/api/public/documents/${doc.shareToken}` });
};

// DELETE /api/documents/:id/share : the link stops working
const unshare = async (req, res) => {
  const doc = await findDoc(req);
  doc.shareToken = null;
  doc.shareExpiresAt = null;
  await doc.save();
  res.json({ message: "Sharing stopped" });
};

// GET /api/public/documents/:token (no sign-in): the shared file, while its link is valid
// Someone opening a dead link from WhatsApp sees a short page, not JSON
const linkProblem = (res, status, message) => res.status(status).type("html").send(
  `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Document link</title></head>`
  + `<body style="font-family:system-ui,sans-serif;background:#f8fafc;display:flex;min-height:100vh;align-items:center;justify-content:center;margin:0">`
  + `<div style="background:#fff;border:1px solid #e2e8f0;border-radius:16px;padding:28px;max-width:360px;text-align:center;color:#334155">`
  + `<div style="font-size:40px">📄</div><h1 style="font-size:18px;margin:8px 0">${message}</h1><p style="font-size:14px;color:#64748b">Ask the sender to share the document again.</p></div></body></html>`,
);

const shared = async (req, res) => {
  const token = String(req.params.token || "");
  if (!/^[A-Za-z0-9_-]{20,64}$/.test(token)) return linkProblem(res, 404, "This link is not valid");
  const doc = await Document.findOne({ shareToken: token }).lean();
  if (!doc) return linkProblem(res, 404, "This link is not valid or sharing was stopped");
  if (!(doc.shareExpiresAt > new Date())) return linkProblem(res, 410, "This link has expired");
  if (!fs.existsSync(filePath(doc))) return linkProblem(res, 404, "This document is no longer available");
  sendFile(res, doc, Boolean(req.query.download));
};

module.exports = { receiveFiles, listTypes, addType, removeType, list, upload, update, remove, file, share, unshare, shared, MAX_MB, MAX_FILES };
