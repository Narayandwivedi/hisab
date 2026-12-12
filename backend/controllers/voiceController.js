// Voice entry: speech -> text (Groq Whisper), text -> a ready-to-save entry (Groq LLM).
// The entry is only a draft with ids filled in; the app saves it through the normal
// sales / purchases / money / expenses endpoints, so every usual check still applies.
const Item = require("../models/Item");
const Party = require("../models/Party");
const Account = require("../models/Account");
const ExpenseType = require("../models/ExpenseType");
const { ensureDefaultExpenseTypes } = require("./expenseController");
const { HttpError, toNumber, round2 } = require("../utils/helpers");

const GROQ_URL = "https://api.groq.com/openai/v1";
// Tried in order: Groq retires models now and then, so a missing one falls through to the next
const CHAT_MODELS = () => [...new Set([process.env.GROQ_MODEL, "openai/gpt-oss-120b", "qwen/qwen3.8-27b", "openai/gpt-oss-20b"].filter(Boolean))];
let workingModel = null;
const STT_MODEL = () => process.env.GROQ_STT_MODEL || "whisper-large-v3";

const groqKey = () => {
  const key = String(process.env.GROQ_API_KEY || "").trim();
  if (!key) throw new HttpError("Voice entry is not set up: add GROQ_API_KEY to backend/.env and restart the server", 503);
  return key;
};

const groqError = async (res) => {
  let msg = `Groq error ${res.status}`;
  try {
    const body = await res.json();
    if (body?.error?.message) msg = `Groq: ${body.error.message}`;
  } catch { /* not JSON */ }
  return new HttpError(res.status === 401 ? "Groq API key is wrong or expired (check GROQ_API_KEY in backend/.env)" : msg, 502);
};

/* ---------- Speech to text ---------- */

// Body: the raw recorded audio (audio/webm, audio/ogg, audio/mp4, audio/wav ...). ?lang=en|hi
const transcribe = async (req, res) => {
  const key = groqKey();
  if (!Buffer.isBuffer(req.body) || !req.body.length) throw new HttpError("No audio received. Hold the mic and speak again.");
  const type = String(req.headers["content-type"] || "audio/webm").split(";")[0];
  const ext = { "audio/webm": "webm", "audio/ogg": "ogg", "audio/mp4": "m4a", "audio/mpeg": "mp3", "audio/wav": "wav", "audio/x-wav": "wav" }[type] || "webm";
  const lang = req.query.lang === "hi" ? "hi" : "en";

  const form = new FormData();
  form.append("file", new Blob([req.body], { type }), `voice.${ext}`);
  form.append("model", STT_MODEL());
  form.append("language", lang);
  form.append("temperature", "0");
  form.append("response_format", "json");
  // Helps Whisper spell business words and Indian amounts right
  form.append("prompt", lang === "hi"
    ? "बिक्री, खरीद, खर्चा, पैसे मिले, पैसे दिए, रुपये, हज़ार, लाख, पूरा पेमेंट, कैश, बैंक"
    : "Sale, purchase, expense, money received, money paid, rupees, thousand, lakh, fully paid, cash, bank, UPI");

  const r = await fetch(`${GROQ_URL}/audio/transcriptions`, { method: "POST", headers: { Authorization: `Bearer ${key}` }, body: form });
  if (!r.ok) throw await groqError(r);
  const data = await r.json();
  res.json({ text: String(data.text || "").trim() });
};

/* ---------- Text to entry ---------- */

const norm = (s) => String(s || "").toLowerCase().normalize("NFKD").replace(/[^a-z0-9ऀ-ॿ]+/g, "");

// Finds a record by name: exact, then ignoring spaces / case, then one containing the other
const matchByName = (list, name) => {
  const n = norm(name);
  if (!n) return null;
  return list.find((x) => norm(x.name) === n)
    || list.find((x) => norm(x.name).includes(n) || n.includes(norm(x.name)))
    || null;
};

const CASH_CUSTOMER = "Cash Customer";

const todayIST = () => new Date(Date.now() + 5.5 * 3600 * 1000).toISOString().slice(0, 10);

const buildPrompt = (ctx) => `You turn a short spoken command from an Indian small-business owner into ONE accounting entry.
The command may be English, Hindi (Devanagari) or Hinglish. Today is ${ctx.today}.

The business's records (use these EXACT names when the user means one of them, even if spoken loosely or misspelled by speech-to-text):
ITEMS (name | sale rate | purchase rate | own product? | commission work?):
${ctx.items || "(none)"}
PARTIES (name | customer/supplier):
${ctx.parties || "(none)"}
CASH/BANK ACCOUNTS (name | type):
${ctx.accounts || "(none)"}
EXPENSE TYPES:
${ctx.expenseTypes || "(none)"}

Entry kinds:
- "sale": we sold items to a customer. "received" = money taken now.
- "purchase": we bought items from a supplier. "received" = money we paid now.
- "receipt": a customer paid us money (no items). e.g. "received 2000 from Ramesh", "Ramesh se 2000 mile".
- "payment": we paid a supplier (no items). e.g. "paid 3000 to Gupshup".
- "expense": business spending nobody pays back (rent, salary, hosting, petrol, chai...). e.g. "expense 500 electricity", "500 ka bijli bill".
- "unknown": cannot tell what to do.

Rules:
- Amounts: "5000 rs", "5k", "five thousand", "paanch hazaar", "1.5 lakh" -> numbers. Never invent an amount.
- For an item line, if the user gives a single money figure for a line (e.g. "RTO Sarthi sale 2, 10000"), it is the LINE TOTAL -> put it in "lineTotal". Only use "rate" when they say each / per / rate / "ek ka".
- If no quantity is said, quantity = 1. If no amount is said for an item, leave rate and lineTotal null (the item's usual rate will be used).
- "all paid", "full paid", "fully paid", "paid", "cash sale", "pura paid", "payment ho gaya", "paise mil gaye" -> received = "full". "credit", "udhaar", "baaki", "not paid", "unpaid" -> received = "none". "paid 2000" / "2000 advance" on a sale -> received = 2000. Not mentioned -> "none".
- Account: only set if they name cash / bank / UPI / an account name; otherwise null.
- Date: "today"/"aaj" = today, "yesterday"/"kal" (past context) = the day before, "15 November" etc. -> YYYY-MM-DD. Not said -> null.
- Party: the customer / supplier name if said, else null. Use an existing party's exact name if it matches; otherwise give the name as spoken (it will be created).
- Commission items need the supplier who does the work ("agent") and their rate ("costRate") if said.
- For an expense: "expenseType" must be one of the EXPENSE TYPES (pick the closest; "Other" if nothing fits). "paidTo" = who was paid if said. "item" = the product it is for, if said.
- "notes": anything else useful the user said, short. Otherwise "".
- "summary": one short line describing the entry, in the SAME language and script as the command (English command -> English summary).

Reply with JSON only, exactly this shape:
{"kind":"sale|purchase|receipt|payment|expense|unknown","party":string|null,"date":"YYYY-MM-DD"|null,"account":string|null,
 "lines":[{"item":string,"quantity":number,"rate":number|null,"lineTotal":number|null,"agent":string|null,"costRate":number|null}],
 "received":"full"|"none"|number,"amount":number|null,"expenseType":string|null,"paidTo":string|null,"item":string|null,
 "notes":string,"summary":string}
"lines" only for sale/purchase (else []). "amount" only for receipt/payment/expense.`;

const callModel = (model, system, text) => fetch(`${GROQ_URL}/chat/completions`, {
  method: "POST",
  headers: { Authorization: `Bearer ${groqKey()}`, "Content-Type": "application/json" },
  body: JSON.stringify({
    model,
    temperature: 0,
    max_tokens: 2000,
    response_format: { type: "json_object" },
    // gpt-oss models think before answering; a short command needs only a little
    ...(model.startsWith("openai/gpt-oss") ? { reasoning_effort: "low" } : {}),
    messages: [{ role: "system", content: system }, { role: "user", content: text }],
  }),
});

const askGroq = async (system, text) => {
  const models = workingModel ? [workingModel, ...CHAT_MODELS().filter((m) => m !== workingModel)] : CHAT_MODELS();
  let r;
  for (const model of models) {
    r = await callModel(model, system, text);
    if (r.ok) { workingModel = model; break; }
    // Only a missing / retired model moves on to the next one
    const body = await r.clone().json().catch(() => ({}));
    const gone = r.status === 404 || /does not exist|decommissioned|not found|no access/i.test(body?.error?.message || "");
    if (!gone) break;
    console.warn(`Groq model ${model} unavailable, trying the next one`);
  }
  if (!r.ok) throw await groqError(r);
  const data = await r.json();
  try {
    return JSON.parse(data.choices?.[0]?.message?.content || "{}");
  } catch {
    throw new HttpError("Could not understand that. Try saying it again a little differently.", 422);
  }
};

// null / "" mean "not said" (Number(null) would be 0)
const num = (v) => {
  if (v === null || v === undefined || v === "") return null;
  const n = toNumber(v, NaN);
  return Number.isFinite(n) ? n : null;
};

// Body: { text }. Returns a draft entry with ids resolved, plus anything still missing.
const parse = async (req, res) => {
  const text = String(req.body?.text || "").trim();
  if (!text) throw new HttpError("Say or type what to enter");
  if (text.length > 1000) throw new HttpError("That is too long. Say one entry at a time.");

  await ensureDefaultExpenseTypes(req.userId);
  const [items, parties, accounts, types] = await Promise.all([
    Item.find({ userId: req.userId }).select("name saleRate purchaseRate taxRate isPurchased isCommission unit").lean(),
    Party.find({ userId: req.userId }).select("name type").lean(),
    Account.find({ userId: req.userId }).select("name type isDefault").sort({ isDefault: -1, createdAt: 1 }).lean(),
    ExpenseType.find({ userId: req.userId }).select("name").lean(),
  ]);

  // Keep the prompt small for big lists
  const cap = (arr) => arr.slice(0, 300);
  const ai = await askGroq(buildPrompt({
    today: todayIST(),
    items: cap(items).map((i) => `${i.name} | ${i.saleRate} | ${i.purchaseRate} | ${i.isPurchased === false ? "own" : "bought"} | ${i.isCommission ? "commission" : "-"}`).join("\n"),
    parties: cap(parties).map((p) => `${p.name} | ${p.type}`).join("\n"),
    accounts: accounts.map((a) => `${a.name} | ${a.type}`).join("\n"),
    expenseTypes: types.map((t) => t.name).join("\n"),
  }), text);

  const kind = ["sale", "purchase", "receipt", "payment", "expense"].includes(ai.kind) ? ai.kind : "unknown";
  const missing = [];
  const draft = { kind, text, summary: String(ai.summary || "").trim(), notes: String(ai.notes || "").trim(), date: /^\d{4}-\d{2}-\d{2}$/.test(ai.date || "") ? ai.date : todayIST() };

  if (kind === "unknown") {
    return res.json({ ...draft, missing: ["Could not tell if this is a sale, purchase, money received, money paid or expense"] });
  }

  // Account: what they said, else the default one
  const account = (ai.account && (matchByName(accounts, ai.account) || accounts.find((a) => norm(a.type) === norm(ai.account)))) || accounts[0] || null;
  draft.account = account ? String(account._id) : "";
  if (!account) missing.push("Add a cash or bank account first (Cash & Bank)");

  if (kind !== "expense") {
    // A sale with no customer named is a counter / cash sale
    const spoken = String(ai.party || "").trim() || (kind === "sale" ? CASH_CUSTOMER : "");
    const party = spoken ? matchByName(parties, spoken) : null;
    draft.party = party ? String(party._id) : "";
    draft.partyName = party ? party.name : spoken;
    // A new name will be created on save; no name at all must be picked
    draft.newParty = !party && Boolean(spoken);
    draft.defaultParty = spoken === CASH_CUSTOMER;
    if (!spoken) missing.push(kind === "sale" || kind === "receipt" ? "Customer name" : "Supplier name");
  }

  if (kind === "sale" || kind === "purchase") {
    draft.lines = (Array.isArray(ai.lines) ? ai.lines : []).map((l) => {
      const item = matchByName(items, l.item);
      const quantity = num(l.quantity) > 0 ? num(l.quantity) : 1;
      let rate = num(l.rate);
      if (rate === null && num(l.lineTotal) !== null) rate = round2(num(l.lineTotal) / quantity);
      if (rate === null && item) rate = kind === "sale" ? item.saleRate : item.purchaseRate;
      const line = {
        item: item ? String(item._id) : "",
        itemName: item ? item.name : String(l.item || "").trim(),
        quantity,
        rate: rate ?? 0,
        taxRate: item?.taxRate || 0,
        isCommission: Boolean(item?.isCommission),
      };
      if (!item) missing.push(`Item "${line.itemName || "?"}" is not in Items & Services`);
      if (line.isCommission && kind === "sale") {
        const agent = l.agent ? matchByName(parties, l.agent) : null;
        line.agent = agent ? String(agent._id) : "";
        line.costRate = num(l.costRate) ?? (item.purchaseRate || 0);
        if (!agent) missing.push(`Supplier who does "${line.itemName}"`);
      }
      if (!(line.rate > 0)) missing.push(`Rate for "${line.itemName}"`);
      return line;
    });
    if (!draft.lines.length) missing.push("Which item / service");
    // Same rounding as the sale / purchase save
    const total = round2(draft.lines.reduce((s, l) => {
      const amount = round2(l.quantity * l.rate);
      return s + amount + round2((amount * l.taxRate) / 100);
    }, 0));
    draft.total = total;
    draft.nowAmount = ai.received === "full" ? total : Math.min(total, Math.max(0, num(ai.received) || 0));
  }

  if (kind === "receipt" || kind === "payment" || kind === "expense") {
    draft.amount = num(ai.amount) > 0 ? round2(num(ai.amount)) : "";
    if (!draft.amount) missing.push("Amount");
  }

  if (kind === "expense") {
    const type = matchByName(types, ai.expenseType) || matchByName(types, "Other");
    draft.expenseType = type ? String(type._id) : "";
    draft.paidTo = String(ai.paidTo || "").trim();
    const item = ai.item ? matchByName(items, ai.item) : null;
    draft.item = item ? String(item._id) : "";
    if (!type) missing.push("Expense type");
  }

  res.json({ ...draft, missing });
};

module.exports = { transcribe, parse, askGroq, groqKey, groqError, GROQ_URL };
