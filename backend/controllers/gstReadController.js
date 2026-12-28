// Reads a GST certificate or a GST bill (photo, screenshot or PDF) and returns the party details on it:
// name, GSTIN, address, city, state and PIN. Nothing is saved: the Add Party form fills its fields from it.
// Photos go to a Groq vision model; PDFs (e.g. the GST portal's REG-06 certificate) have their text read first.
const multer = require("multer");
const { PDFParse } = require("pdf-parse");
const User = require("../models/User");
const { HttpError } = require("../utils/helpers");
const { GST_STATES, isStateCode, stateOfGstin } = require("../utils/gstStates");
const { askGroq, groqKey, groqError, GROQ_URL } = require("./voiceController");

// Vision-capable Groq model (the same one crusher uses for slips); override with GROQ_VISION_MODEL
const VISION_MODEL = () => process.env.GROQ_VISION_MODEL || "qwen/qwen3.8-27b";
const IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"];

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    if (IMAGE_TYPES.includes(file.mimetype) || file.mimetype === "application/pdf") return cb(null, true);
    cb(new HttpError("Upload a photo, screenshot (JPG / PNG) or PDF of the GST certificate or bill"));
  },
}).single("file");

const receiveFile = (req, res) => new Promise((resolve, reject) => {
  upload(req, res, (err) => {
    if (err?.code === "LIMIT_FILE_SIZE") return reject(new HttpError("That file is too big. The limit is 10 MB."));
    if (err) return reject(err instanceof HttpError ? err : new HttpError(err.message));
    resolve();
  });
});

const PROMPT = `You read Indian GST documents: a GST registration certificate (Form GST REG-06) or a GST tax invoice / bill.
List every business on it that has its details printed (on an invoice: the seller and the buyer / bill-to party).
For each business give:
- "legalName": legal name of business, as printed
- "tradeName": trade name, if printed (else "")
- "gstin": the 15-character GSTIN, exactly as printed, no spaces (else "")
- "address": building / flat, street, area, locality. Do NOT repeat the city, district, state or PIN here.
- "city": city or town (use the district if no city is printed)
- "state": the state name
- "pincode": 6-digit PIN code
- "role": "certificate" for a GST certificate, "seller" or "buyer" for an invoice
Use "" for anything not printed. Never invent details.
Reply with JSON only: {"businesses":[{"legalName":"","tradeName":"","gstin":"","address":"","city":"","state":"","pincode":"","role":""}]}`;

// GSTIN check digit (the 15th character), so a misread number is not filled in
const GSTIN_CHARS = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ";
const validGstin = (gstin) => {
  if (!/^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(gstin)) return false;
  let sum = 0;
  for (let i = 0; i < 14; i += 1) {
    const product = GSTIN_CHARS.indexOf(gstin[i]) * (i % 2 ? 2 : 1);
    sum += Math.floor(product / 36) + (product % 36);
  }
  return GSTIN_CHARS[(36 - (sum % 36)) % 36] === gstin[14];
};

// "Chhattisgarh" / "CG" / "22" -> "22"
const NAME_TO_CODE = new Map(Object.entries(GST_STATES).map(([code, name]) => [name.toLowerCase().replace(/[^a-z]/g, ""), code]));
const SHORT = { cg: "22", mp: "23", mh: "27", up: "09", dl: "07", ka: "29", tn: "33", ts: "36", tg: "36", ap: "37", wb: "19", gj: "24", rj: "08", hr: "06", pb: "03", od: "21", or: "21", jh: "20", br: "10", kl: "32", ga: "30", uk: "05", ua: "05" };
const stateCode = (raw) => {
  const s = String(raw || "").trim();
  if (isStateCode(s.padStart(2, "0"))) return s.padStart(2, "0");
  const key = s.toLowerCase().replace(/[^a-z]/g, "");
  if (SHORT[key]) return SHORT[key];
  if (NAME_TO_CODE.has(key)) return NAME_TO_CODE.get(key);
  // "Jammu and Kashmir" vs "Jammu & Kashmir"
  const loose = key.replace(/and/g, "");
  for (const [name, code] of NAME_TO_CODE) if (name.replace(/and/g, "") === loose) return code;
  return "";
};

const clean = (v, max = 200) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);

const tidy = (b) => {
  let gstin = clean(b.gstin).toUpperCase().replace(/[^0-9A-Z]/g, "");
  const gstinOk = validGstin(gstin);
  if (!gstinOk) gstin = "";
  const pincode = (clean(b.pincode).match(/\b\d{6}\b/) || [""])[0];
  const legalName = clean(b.legalName, 120);
  const tradeName = clean(b.tradeName, 120);
  return {
    // The name people know the business by
    name: tradeName || legalName,
    legalName: tradeName && legalName && tradeName.toLowerCase() !== legalName.toLowerCase() ? legalName : "",
    gstin,
    // The GSTIN's own state wins over what was read
    state: stateOfGstin(gstin) || stateCode(b.state),
    address: clean(b.address, 300),
    city: clean(b.city, 80),
    pincode,
    role: ["certificate", "seller", "buyer"].includes(b.role) ? b.role : "",
    gstinUnclear: Boolean(clean(b.gstin)) && !gstinOk,
  };
};

const readImage = async (file) => {
  const key = groqKey();
  const dataUrl = `data:${file.mimetype};base64,${file.buffer.toString("base64")}`;
  let r;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    r = await fetch(`${GROQ_URL}/chat/completions`, {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model: VISION_MODEL(),
        temperature: 0,
        max_tokens: 1500,
        reasoning_format: "hidden",
        messages: [{ role: "user", content: [{ type: "image_url", image_url: { url: dataUrl } }, { type: "text", text: PROMPT }] }],
      }),
    });
    if (r.status !== 429 && r.status !== 503) break;
    await new Promise((done) => setTimeout(done, 1000 * 2 ** attempt));
  }
  if (!r.ok) throw await groqError(r);
  const data = await r.json();
  const content = String(data.choices?.[0]?.message?.content || "").replace(/<think>[\s\S]*?<\/think>/g, "");
  const json = content.match(/\{[\s\S]*\}/);
  try {
    return JSON.parse(json?.[0] || "{}");
  } catch {
    throw new HttpError("Could not read the document. Try a clearer photo.", 422);
  }
};

const readPdf = async (file) => {
  const parser = new PDFParse({ data: file.buffer });
  let text = "";
  try {
    text = (await parser.getText({ first: 3 })).text || "";
  } catch {
    throw new HttpError("Could not open that PDF. Try a screenshot of it instead.", 422);
  } finally {
    await parser.destroy().catch(() => {});
  }
  text = text.replace(/[ \t]+/g, " ").trim();
  // A scanned PDF has no text in it
  if (text.length < 30) throw new HttpError("This PDF is a scan with no text in it. Upload a photo or screenshot of it instead.", 422);
  return askGroq(PROMPT, `Text of the document:\n${text.slice(0, 12000)}`);
};

// POST /api/parties/read-gst (form field "file") -> { businesses: [{ name, legalName, gstin, address, city, state, pincode, role }] }
const readGstDocument = async (req, res) => {
  await receiveFile(req, res);
  if (!req.file) throw new HttpError("Choose the GST certificate or bill to upload");
  const ai = req.file.mimetype === "application/pdf" ? await readPdf(req.file) : await readImage(req.file);

  // Your own business (on a bill you issued or received) is not the party
  const own = String((await User.findById(req.userId).select("gstin").lean())?.gstin || "").toUpperCase();
  const seen = new Set();
  const businesses = (Array.isArray(ai?.businesses) ? ai.businesses : [])
    .map(tidy)
    .filter((b) => b.name || b.gstin)
    .filter((b) => !own || b.gstin !== own)
    .filter((b) => {
      const key = b.gstin || b.name.toLowerCase();
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  if (!businesses.length) throw new HttpError("No business details found on that document. Try a clearer photo of the GST certificate or bill.", 422);
  res.json({ businesses });
};

module.exports = { readGstDocument, validGstin, stateCode };
