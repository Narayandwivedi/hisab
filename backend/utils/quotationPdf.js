// Quotation as an A4 PDF, in the same style as the sale invoice (blue rules, striped item table,
// blue Grand Total bar, wave footer): business and customer details, place of supply, products with
// description / HSN / discount / GST, CGST + SGST or IGST, advance and balance, amount in words,
// bank details, terms and an authorised signature.
const PDFDocument = require("pdfkit");
const { PAGE, BRAND, drawOuterFrame, drawRule, formatCurrency, formatQty, formatDate, amountInWords, logoBuffer } = require("./saleInvoicePdf");
const { stateName } = require("./gstStates");

const LEFT = PAGE.marginX;
const RIGHT = PAGE.width - PAGE.marginX;
const WIDTH = RIGHT - LEFT;
// Content stays above the footer on the last page, and above the bottom edge on the others
const FOOTER_TOP = 726;
const PAGE_BOTTOM = PAGE.height - 50;

const stateText = (code) => (stateName(code) ? `${stateName(code)} (Code ${code})` : "");

const newPage = (doc) => {
  doc.addPage({ margin: 0 });
  drawOuterFrame(doc);
  return PAGE.marginY + 8;
};

const label = (doc, txt, x, y, opts = {}) => doc.fillColor(BRAND.blue).font("Helvetica-Bold").fontSize(9.5).text(txt, x, y, opts);

/* ---------- Header: business on the left, title and quotation details on the right ---------- */
const drawHeader = (doc, q) => {
  const { profile } = q;
  let textX = LEFT;
  if (profile.logo) {
    try {
      doc.image(profile.logo, LEFT, 40, { fit: [70, 70], valign: "center" });
      textX = LEFT + 82;
    } catch {
      // A logo pdfkit can't read is left out
    }
  }
  const textWidth = 330 - textX;
  const title = profile.name.toUpperCase();
  let size = 17;
  doc.font("Helvetica-Bold");
  while (size > 10 && doc.fontSize(size).widthOfString(title) > textWidth) size -= 0.5;
  doc.fillColor(BRAND.blue).fontSize(size).text(title, textX, 44, { width: textWidth, height: size + 4, ellipsis: true, lineBreak: false });

  let y = 68;
  const lines = [
    { text: profile.address, maxLines: 2 },
    { text: [profile.phone && `Mobile: ${profile.phone}`, profile.email && `Email: ${profile.email}`].filter(Boolean).join("  |  ") },
    { text: profile.gstin && `GSTIN: ${profile.gstin}`, bold: true },
  ].filter((l) => l.text);
  for (const line of lines) {
    doc.fillColor(BRAND.slate).font(line.bold ? "Helvetica-Bold" : "Helvetica").fontSize(9);
    const h = Math.min(doc.heightOfString(line.text, { width: textWidth }), 11.5 * (line.maxLines || 1));
    doc.text(line.text, textX, y, { width: textWidth, height: h, ellipsis: true, lineBreak: (line.maxLines || 1) > 1 });
    y += h + 2.5;
  }

  doc.fillColor(BRAND.invoiceTitle).font("Helvetica-Bold").fontSize(21).text("QUOTATION", RIGHT - 200, 38, { width: 200, align: "right" });
  const meta = [
    ["Quotation No:", q.number],
    ["Date:", formatDate(q.date)],
    ["Valid Until:", formatDate(q.validUntil)],
    q.referenceNo && ["Reference No:", q.referenceNo],
    q.business && ["Product:", q.business],
  ].filter(Boolean);
  let my = 66;
  for (const [k, v] of meta) {
    doc.fillColor(BRAND.muted).font("Helvetica").fontSize(9).text(k, RIGHT - 200, my, { width: 80 });
    doc.fillColor(BRAND.slate).font("Helvetica-Bold").fontSize(9).text(v, RIGHT - 120, my, { width: 120, align: "right", height: 11, ellipsis: true, lineBreak: false });
    my += 13;
  }
  const ruleY = Math.max(124, y + 6, my + 4);
  drawRule(doc, ruleY);
  return ruleY + 12;
};

/* ---------- Customer and place of supply ---------- */
const drawParties = (doc, q, top) => {
  const c = q.customer;
  label(doc, "QUOTATION FOR", LEFT, top);
  let y = top + 15;
  doc.fillColor(BRAND.slate).font("Helvetica-Bold").fontSize(10.5).text(c.name, LEFT, y, { width: 300, height: 13, ellipsis: true, lineBreak: false });
  y += 15;
  const rows = [
    c.contactPerson && `Kind Attn: ${c.contactPerson}`,
    [c.mobile && `Mobile: ${c.mobile}`, c.email && `Email: ${c.email}`].filter(Boolean).join("  |  "),
    c.address,
    c.gstin ? `GSTIN: ${c.gstin}` : null,
    stateText(c.state) && `State: ${stateText(c.state)}`,
  ].filter(Boolean);
  for (const row of rows) {
    doc.fillColor(BRAND.slate).font(row.startsWith("GSTIN") ? "Helvetica-Bold" : "Helvetica").fontSize(9);
    const h = Math.min(doc.heightOfString(row, { width: 300 }), 34);
    doc.text(row, LEFT, y, { width: 300, height: h, ellipsis: true });
    y += h + 3;
  }

  // Place of supply box on the right
  const bx = 356;
  const bw = RIGHT - bx;
  doc.roundedRect(bx, top - 2, bw, 64, 4).fillAndStroke("#f5f8fc", BRAND.line);
  label(doc, "PLACE OF SUPPLY", bx + 10, top + 6);
  doc.fillColor(BRAND.slate).font("Helvetica-Bold").fontSize(9.5).text(stateText(q.placeOfSupply) || "-", bx + 10, top + 21, { width: bw - 20, height: 12, ellipsis: true, lineBreak: false });
  doc.fillColor(BRAND.muted).font("Helvetica").fontSize(8.5)
    .text(q.taxAmount > 0 ? (q.interState ? "Inter-state supply: IGST" : "Intra-state supply: CGST + SGST") : "No GST on this quotation", bx + 10, top + 37, { width: bw - 20 });

  const end = Math.max(y, top + 66) + 6;
  drawRule(doc, end);
  return end + 12;
};

/* ---------- Items ---------- */
const COLUMNS = [
  { key: "no", label: "#", x: 0, w: 18, align: "center" },
  { key: "name", label: "PRODUCT / SERVICE", x: 20, w: 152, align: "left" },
  { key: "hsn", label: "HSN/SAC", x: 172, w: 46, align: "center" },
  { key: "qty", label: "QTY", x: 218, w: 50, align: "center" },
  { key: "rate", label: "RATE", x: 268, w: 56, align: "right" },
  { key: "disc", label: "DISC.", x: 326, w: 32, align: "center" },
  { key: "taxable", label: "TAXABLE", x: 358, w: 60, align: "right" },
  { key: "gst", label: "GST", x: 420, w: 32, align: "center" },
  { key: "total", label: "TOTAL", x: 452, w: 71, align: "right" },
];

const drawTableHeader = (doc, y) => {
  doc.rect(LEFT, y, WIDTH, 24).fill(BRAND.blue);
  doc.fillColor("#ffffff").font("Helvetica-Bold").fontSize(8);
  for (const c of COLUMNS) doc.text(c.label, LEFT + c.x, y + 8.5, { width: c.w, align: c.align });
  return y + 24;
};

const drawItems = (doc, q, top) => {
  let y = drawTableHeader(doc, top);
  const nameCol = COLUMNS[1];
  q.items.forEach((item, index) => {
    doc.font("Helvetica").fontSize(7.5);
    const desc = item.description ? item.description.replace(/\s*\n\s*/g, " ") : "";
    const descH = desc ? Math.min(doc.heightOfString(desc, { width: nameCol.w - 4 }), 27) : 0;
    const rowH = Math.max(22, 14 + descH + (desc ? 6 : 0));
    if (y + rowH > PAGE_BOTTOM) y = drawTableHeader(doc, newPage(doc));
    doc.rect(LEFT, y, WIDTH, rowH).fill(index % 2 === 0 ? "#ffffff" : BRAND.zebra);
    const cells = {
      no: String(index + 1),
      hsn: item.hsnSac || "-",
      qty: `${formatQty(item.quantity)}${item.unit ? ` ${item.unit}` : ""}`,
      rate: formatCurrency(item.rate),
      disc: item.discount ? `${formatQty(item.discount)}%` : "-",
      taxable: formatCurrency(item.amount),
      gst: `${formatQty(item.taxRate || 0)}%`,
      total: formatCurrency(item.total),
    };
    doc.fillColor(BRAND.slate).font("Helvetica").fontSize(8.5);
    for (const c of COLUMNS) {
      if (c.key === "name") continue;
      doc.text(cells[c.key], LEFT + c.x, y + 7, { width: c.w, align: c.align, height: 11, ellipsis: true, lineBreak: false });
    }
    doc.font("Helvetica-Bold").fontSize(8.5).text(item.itemName, LEFT + nameCol.x, y + 7, { width: nameCol.w - 4, height: 11, ellipsis: true, lineBreak: false });
    if (desc) doc.fillColor(BRAND.muted).font("Helvetica").fontSize(7.5).text(desc, LEFT + nameCol.x, y + 19, { width: nameCol.w - 4, height: descH, ellipsis: true });
    drawRule(doc, y + rowH, LEFT, RIGHT, BRAND.line);
    y += rowH;
  });
  return y + 12;
};

/* ---------- Totals (right) with amount in words and bank details (left) ---------- */
const totalRows = (q) => {
  const pct = (part) => {
    const rates = [...new Set(q.items.filter((l) => l.taxRate > 0).map((l) => l.taxRate))];
    return rates.length === 1 ? ` @${formatQty(part === "igst" ? rates[0] : rates[0] / 2)}%` : "";
  };
  const rows = [
    ["Total Quantity", formatQty(q.totalQuantity)],
    ["Subtotal", formatCurrency(q.subtotal)],
  ];
  if (q.discountAmount > 0) rows.push(["Discount", `- ${formatCurrency(q.discountAmount)}`]);
  rows.push(["Taxable Amount", formatCurrency(q.taxableAmount)]);
  if (q.taxAmount > 0) {
    if (q.interState) rows.push([`IGST${pct("igst")}`, formatCurrency(q.igst)]);
    else rows.push([`CGST${pct("cgst")}`, formatCurrency(q.cgst)], [`SGST${pct("sgst")}`, formatCurrency(q.sgst)]);
  }
  return rows;
};
const afterRows = (q) => (q.advanceAmount > 0 ? [["Advance Payment", formatCurrency(q.advanceAmount)], ["Balance Amount", formatCurrency(q.balanceAmount)]] : []);
const totalsHeight = (q) => 17 * totalRows(q).length + 34 + 17 * afterRows(q).length;

const drawTotals = (doc, q, top) => {
  const lx = 330;
  const vx = 440;
  let y = top;
  for (const [k, v] of totalRows(q)) {
    doc.fillColor(BRAND.slate).font("Helvetica").fontSize(9.5).text(k, lx, y, { width: 105, align: "right" }).text(v, vx, y, { width: RIGHT - vx, align: "right" });
    drawRule(doc, y + 13, lx, RIGHT, BRAND.line);
    y += 17;
  }
  doc.rect(lx - 6, y, RIGHT - lx + 6, 26).fill(BRAND.totalBg);
  doc.fillColor("#ffffff").font("Helvetica-Bold").fontSize(11.5).text("Grand Total", lx, y + 8, { width: 105, align: "right" }).text(formatCurrency(q.total), vx, y + 8, { width: RIGHT - vx, align: "right" });
  y += 34;
  afterRows(q).forEach(([k, v], i) => {
    const strong = i === 1;
    doc.fillColor(strong ? "#b45309" : BRAND.slate).font(strong ? "Helvetica-Bold" : "Helvetica").fontSize(9.5)
      .text(k, lx, y, { width: 105, align: "right" }).text(v, vx, y, { width: RIGHT - vx, align: "right" });
    y += 17;
  });
  return y;
};

const drawWordsAndBank = (doc, q, top) => {
  const w = 280;
  label(doc, "Amount in Words", LEFT, top);
  doc.fillColor(BRAND.slate).font("Helvetica-Oblique").fontSize(9).text(amountInWords(q.total), LEFT, top + 13, { width: w, height: 34, ellipsis: true });
  let y = top + 13 + Math.min(doc.heightOfString(amountInWords(q.total), { width: w }), 34) + 10;
  const p = q.profile;
  const bank = [["Account Name", p.accountHolder], ["Bank", p.bankName], ["Account No", p.accountNumber], ["IFSC", p.ifsc], ["UPI ID", p.upiId]].filter(([, v]) => v);
  if (bank.length && (p.bankName || p.accountNumber || p.upiId)) {
    label(doc, "Bank / Payment Details", LEFT, y);
    y += 14;
    for (const [k, v] of bank) {
      doc.fillColor(BRAND.muted).font("Helvetica").fontSize(8.5).text(k, LEFT, y, { width: 72 });
      doc.fillColor(BRAND.slate).font("Helvetica-Bold").fontSize(8.5).text(v, LEFT + 74, y, { width: w - 74, height: 11, ellipsis: true, lineBreak: false });
      y += 12;
    }
  }
  return y;
};
const wordsAndBankHeight = (q) => 60 + 14 + 12 * 5;

/* ---------- Terms, signature, footer ---------- */
const drawTextBlock = (doc, title, body, y) => {
  if (y + 34 > FOOTER_TOP) y = newPage(doc);
  label(doc, title, LEFT, y);
  y += 13;
  doc.fillColor(BRAND.slate).font("Helvetica").fontSize(8.5);
  for (const line of body.split(/\r?\n/)) {
    const h = doc.heightOfString(line || " ", { width: WIDTH });
    if (y + h > PAGE_BOTTOM) {
      y = newPage(doc);
      doc.fillColor(BRAND.slate).font("Helvetica").fontSize(8.5);
    }
    doc.text(line || " ", LEFT, y, { width: WIDTH });
    y += h + 1.5;
  }
  return y + 8;
};

// Up to three short blocks in one row (each wraps within its column, at most 4 lines)
const drawColumns = (doc, blocks, y) => {
  const gap = 14;
  const w = (WIDTH - gap * (blocks.length - 1)) / blocks.length;
  doc.font("Helvetica").fontSize(8.5);
  const heights = blocks.map(([, body]) => Math.min(doc.heightOfString(body, { width: w }), 44));
  const h = 13 + Math.max(...heights);
  if (y + h > FOOTER_TOP) y = newPage(doc);
  blocks.forEach(([title, body], i) => {
    const x = LEFT + i * (w + gap);
    label(doc, title, x, y, { width: w });
    doc.fillColor(BRAND.slate).font("Helvetica").fontSize(8.5).text(body, x, y + 13, { width: w, height: heights[i], ellipsis: true });
  });
  return y + h + 8;
};

const SIGNATURE_HEIGHT = 66;
const drawSignature = (doc, q, y) => {
  const x = RIGHT - 200;
  doc.fillColor(BRAND.slate).font("Helvetica-Bold").fontSize(9.5).text(`For ${q.profile.name}`, x, y, { width: 200, align: "right", height: 12, ellipsis: true, lineBreak: false });
  drawRule(doc, y + 46, x + 40, RIGHT, BRAND.slate);
  doc.fillColor(BRAND.muted).font("Helvetica").fontSize(8.5).text("Authorised Signatory", x, y + 51, { width: 200, align: "right" });
  doc.fillColor(BRAND.muted).font("Helvetica").fontSize(8).text("Customer acceptance (sign & stamp)", LEFT, y + 51, { width: 200 });
  drawRule(doc, y + 46, LEFT, LEFT + 160, BRAND.line);
};

const drawFooter = (doc, q) => {
  doc.fillColor(BRAND.slate).font("Helvetica-Oblique").fontSize(11.5).text("Thank you for the opportunity. We look forward to working with you!", 0, 733, { width: PAGE.width, align: "center" });
  doc.fillColor(BRAND.muted).font("Helvetica").fontSize(7.5).text(`${q.number}  ·  This is a computer generated quotation, not a tax invoice.`, 0, 749, { width: PAGE.width, align: "center" });
  doc.save();
  doc.fillColor("#1d5cab")
    .moveTo(0, PAGE.height - 82)
    .quadraticCurveTo(PAGE.width * 0.28, PAGE.height - 28, PAGE.width * 0.58, PAGE.height - 64)
    .quadraticCurveTo(PAGE.width * 0.82, PAGE.height - 94, PAGE.width, PAGE.height - 54)
    .lineTo(PAGE.width, PAGE.height).lineTo(0, PAGE.height).closePath().fill();
  doc.fillColor("#7fa9d8")
    .moveTo(0, PAGE.height - 66)
    .quadraticCurveTo(PAGE.width * 0.32, PAGE.height - 22, PAGE.width * 0.64, PAGE.height - 52)
    .quadraticCurveTo(PAGE.width * 0.84, PAGE.height - 72, PAGE.width, PAGE.height - 48)
    .lineTo(PAGE.width, PAGE.height).lineTo(0, PAGE.height).closePath().fillOpacity(0.45).fill();
  doc.restore();
};

/** Writes the quotation PDF to `out` (e.g. the HTTP response). `quotation` may be unsaved (preview). */
const writeQuotationPdf = async (out, { quotation: s, user }) => {
  const q = {
    number: s.quotationNo,
    date: s.quotationDate,
    validUntil: s.validUntil,
    referenceNo: s.referenceNo,
    business: s.business,
    items: s.items || [],
    totalQuantity: s.totalQuantity ?? (s.items || []).reduce((n, l) => n + Number(l.quantity || 0), 0),
    subtotal: s.subtotal,
    discountAmount: s.discountAmount,
    taxableAmount: s.taxableAmount,
    taxAmount: s.taxAmount,
    cgst: s.cgst ?? (s.interState ? 0 : s.taxAmount / 2),
    sgst: s.sgst ?? (s.interState ? 0 : s.taxAmount / 2),
    igst: s.igst ?? (s.interState ? s.taxAmount : 0),
    interState: Boolean(s.interState),
    placeOfSupply: s.placeOfSupply || s.customerState,
    total: s.totalAmount,
    advanceAmount: s.advanceAmount || 0,
    balanceAmount: s.balanceAmount ?? s.totalAmount,
    customer: {
      name: s.customerName || "Customer",
      contactPerson: s.contactPerson,
      mobile: s.customerMobile,
      email: s.customerEmail,
      gstin: s.customerGstin,
      address: String(s.customerAddress || "").replace(/\s*\n\s*/g, ", "),
      state: s.customerState,
    },
    profile: {
      name: user.name || "Business",
      email: user.email,
      phone: user.mobile,
      address: user.address ? user.address.replace(/\s*\n\s*/g, ", ") : "",
      gstin: user.gstin,
      logo: logoBuffer(user.logo),
      accountHolder: user.accountHolder || user.name,
      bankName: user.bankName,
      accountNumber: user.accountNumber,
      ifsc: user.ifsc,
      upiId: user.upiId,
    },
  };

  const doc = new PDFDocument({ size: "A4", margin: 0, info: { Title: `${q.number} ${q.customer.name}`, Author: q.profile.name } });
  doc.pipe(out);
  drawOuterFrame(doc);
  let y = drawHeader(doc, q);
  y = drawParties(doc, q, y);
  y = drawItems(doc, q, y);

  if (y + Math.max(totalsHeight(q), wordsAndBankHeight(q)) > PAGE_BOTTOM) y = newPage(doc);
  const top = y;
  y = Math.max(drawTotals(doc, q, top), drawWordsAndBank(doc, q, top)) + 12;

  // Short terms side by side, then the long ones full width
  const short = [["Payment Terms", s.paymentTerms], ["Delivery / Service Terms", s.deliveryTerms], ["Validity", s.validityText]]
    .map(([t, v]) => [t, String(v || "").trim()]).filter(([, v]) => v);
  if (short.length) y = drawColumns(doc, short, y);
  for (const [title, body] of [["Terms & Conditions", s.terms], ["Notes", s.notes]]) {
    if (String(body || "").trim()) y = drawTextBlock(doc, title, String(body).trim(), y);
  }

  if (y + SIGNATURE_HEIGHT > FOOTER_TOP) y = newPage(doc);
  drawSignature(doc, q, y + 4);
  drawFooter(doc, q);
  doc.end();
};

module.exports = { writeQuotationPdf };
