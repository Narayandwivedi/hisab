const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const multer = require("multer");
const Attachment = require("../models/Attachment");
const { HttpError, isId } = require("../utils/helpers");

// Files are saved in backend/uploads/<userId>/
const UPLOAD_DIR = path.join(__dirname, "..", "uploads");
const MAX_BYTES = 8 * 1024 * 1024;
const ALLOWED = {
  "image/jpeg": ".jpg",
  "image/png": ".png",
  "image/webp": ".webp",
  "image/gif": ".gif",
  "image/heic": ".heic",
  "image/heif": ".heif",
  "application/pdf": ".pdf",
};

const userDir = (userId) => path.join(UPLOAD_DIR, String(userId));

const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    const dir = userDir(req.userId);
    fs.mkdir(dir, { recursive: true }, (err) => cb(err, dir));
  },
  // Random name on disk, so two files with the same name never clash
  filename: (req, file, cb) => cb(null, `${Date.now()}-${crypto.randomBytes(6).toString("hex")}${ALLOWED[file.mimetype]}`),
});

const multerUpload = multer({
  storage,
  limits: { fileSize: MAX_BYTES, files: 1 },
  fileFilter: (req, file, cb) => {
    if (ALLOWED[file.mimetype]) return cb(null, true);
    cb(new HttpError("Only photos (JPG, PNG, WEBP) or PDF files can be attached"));
  },
}).single("file");

// Runs multer and turns its errors into clear messages
const receiveFile = (req, res, next) => multerUpload(req, res, (err) => {
  if (!err) return next();
  if (err.code === "LIMIT_FILE_SIZE") return next(new HttpError("The file is too big. Keep it under 8 MB."));
  next(err instanceof HttpError ? err : new HttpError(err.message || "Upload failed"));
});

// POST /api/attachments  (multipart form, field "file")
const upload = async (req, res) => {
  if (!req.file) throw new HttpError("Choose a file to upload");
  const file = await Attachment.create({
    userId: req.userId,
    name: String(req.file.originalname || "file").slice(0, 150),
    mimeType: req.file.mimetype,
    size: req.file.size,
    fileName: req.file.filename,
  });
  res.status(201).json({ _id: file._id, name: file.name, mimeType: file.mimeType, size: file.size });
};

// GET /api/attachments/:id : the file itself, only for its owner
const download = async (req, res) => {
  if (!isId(req.params.id)) throw new HttpError("File not found", 404);
  const file = await Attachment.findOne({ _id: req.params.id, userId: req.userId }).lean();
  if (!file) throw new HttpError("File not found", 404);
  const fullPath = path.join(userDir(req.userId), path.basename(file.fileName));
  if (!fs.existsSync(fullPath)) throw new HttpError("The file is missing from the uploads folder", 404);
  res.setHeader("Content-Type", file.mimeType);
  res.setHeader("Content-Disposition", `inline; filename="${encodeURIComponent(file.name)}"`);
  res.sendFile(fullPath);
};

module.exports = { receiveFile, upload, download, userDir };
