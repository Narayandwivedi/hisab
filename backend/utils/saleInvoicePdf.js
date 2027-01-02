// Sale invoice as an A4 PDF. Same layout as the Accounts software's invoice (blue header rule, BILL TO,
// striped item table, blue Grand Total bar, bank details + "Scan to Pay" UPI QR, thank-you footer),
// plus what a GST sale needs: customer GSTIN, GST % per line and CGST + SGST or IGST.
const PDFDocument = require("pdfkit");
const QRCode = require("qrcode");

const PAGE = { width: 595.28, height: 841.89, marginX: 34, marginY: 34 };

const BRAND = {
  blue: "#144b96",
  invoiceTitle: "#7c8ca3",
  slate: "#334155",
  muted: "#64748b",
  line: "#d9e2ec",
  zebra: "#f1f5f9",
  totalBg: "#144b96",
};

const { stateName, stateOfGstin, sellerState, splitTax } = require("./gstStates");

// { code, name } for a state code, or null
const stateOf = (code) => (code && stateName(code) ? { code: String(code), name: stateName(code) } : null);

const round2 = (v) => Math.round(Number(v || 0) * 100) / 100;
const formatCurrency = (value) => Number(value || 0).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const formatQty = (value) => Number(value || 0).toLocaleString("en-IN", { maximumFractionDigits: 4 });
const formatDate = (value) => {
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? "-" : d.toLocaleDateString("en-GB", { day: "2-digit", month: "2-digit", year: "numeric", timeZone: "Asia/Kolkata" });
};

/* ---------- Amount in words (Indian system) ---------- */
const ONES = ["", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten", "Eleven", "Twelve", "Thirteen",
  "Fourteen", "Fifteen", "Sixteen", "Seventeen", "Eighteen", "Nineteen"];
const TENS = ["", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety"];
const twoDigits = (n) => (n < 20 ? ONES[n] : `${TENS[Math.floor(n / 10)]} ${ONES[n % 10]}`.trim());
const belowThousand = (n) => [n >= 100 ? `${ONES[Math.floor(n / 100)]} Hundred` : "", twoDigits(n % 100)].filter(Boolean).join(" ");
const indianWords = (n) => {
  if (n === 0) return "Zero";
  const parts = [];
  const crore = Math.floor(n / 1e7);
  if (crore) parts.push(`${indianWords(crore)} Crore`);
  if (Math.floor((n % 1e7) / 1e5)) parts.push(`${twoDigits(Math.floor((n % 1e7) / 1e5))} Lakh`);
  if (Math.floor((n % 1e5) / 1000)) parts.push(`${twoDigits(Math.floor((n % 1e5) / 1000))} Thousand`);
  if (n % 1000) parts.push(belowThousand(n % 1000));
  return parts.join(" ");
};
const amountInWords = (amount) => {
  const total = round2(Math.max(0, amount));
  const rupees = Math.floor(total);
  const paise = Math.round((total - rupees) * 100);
  return `${indianWords(rupees)} Rupees${paise ? ` and ${twoDigits(paise)} Paise` : ""} Only`;
};

// Plain "@" and %20 for spaces: some UPI apps don't decode %40 or "+"
const upiUrl = ({ upiId, name, amount, invoiceNo }) =>
  `upi://pay?pa=${upiId}&pn=${encodeURIComponent(name || "")}&am=${Number(amount).toFixed(2)}&cu=INR&tn=${encodeURIComponent(`Invoice ${invoiceNo}`)}`;

// The logo is stored as a PNG / JPG data URL; pdfkit draws it from a buffer
const logoBuffer = (dataUrl) => {
  const m = /^data:image\/(png|jpeg);base64,(.+)$/.exec(String(dataUrl || ""));
  return m ? Buffer.from(m[2], "base64") : null;
};

/* ---------- Drawing ---------- */

const drawOuterFrame = (doc) => {
  doc.rect(16, 16, PAGE.width - 32, PAGE.height - 32).lineWidth(1).strokeColor("#dbe4ee").stroke();
};

const drawRule = (doc, y, x1 = PAGE.marginX, x2 = PAGE.width - PAGE.marginX, color = "#cad5e2") => {
  doc.moveTo(x1, y).lineTo(x2, y).lineWidth(1).strokeColor(color).stroke();
};

const drawHeader = (doc, inv) => {
  const { profile, customer } = inv;
  let textX = PAGE.marginX;
  if (profile.logo) {
    try {
      doc.image(profile.logo, PAGE.marginX, 44, { fit: [72, 72], valign: "center" });
      textX = PAGE.marginX + 84;
    } catch {
      // A logo pdfkit can't read is left out
    }
  }
  const textWidth = 345 - textX;

  // Long business names get a smaller font instead of being cut
  const title = profile.name.toUpperCase();
  let size = 18;
  doc.font("Helvetica-Bold");
  while (size > 11 && doc.fontSize(size).widthOfString(title) > textWidth) size -= 0.5;
  doc.fillColor(BRAND.blue).fontSize(size)
    .text(title, textX, 50 + (18 - size) / 2, { width: textWidth, height: size + 4, ellipsis: true, lineBreak: false });

  // Under the name: mobile (and email), then address (up to 2 lines), then GSTIN, each on its own line
  const lines = [
    { text: [profile.phone && `Mobile: ${profile.phone}`, profile.email && `Email: ${profile.email}`].filter(Boolean).join("  |  ") },
    { text: profile.address, maxLines: 2 },
    { text: profile.gstin && `GSTIN: ${profile.gstin}`, bold: true },
  ].filter((l) => l.text);
  let y = 76;
  for (const line of lines) {
    doc.fillColor(BRAND.slate).font(line.bold ? "Helvetica-Bold" : "Helvetica").fontSize(9.5);
    const height = Math.min(doc.heightOfString(line.text, { width: textWidth }), 12 * (line.maxLines || 1));
    doc.text(line.text, textX, y, { width: textWidth, height, ellipsis: true, lineBreak: (line.maxLines || 1) > 1 });
    y += height + 3;
  }

  doc.fillColor(BRAND.invoiceTitle).font("Helvetica-Bold").fontSize(20)
    .text(inv.isGst ? "TAX INVOICE" : "INVOICE", PAGE.width - PAGE.marginX - 210, 40, { width: 210, align: "right" });

  drawRule(doc, 138);

  // Bill to
  let leftY = 154;
  doc.fillColor(BRAND.blue).font("Helvetica-Bold").fontSize(12).text("BILL TO:", PAGE.marginX, leftY);
  leftY += 20;
  // Every line wraps to its full length (nothing is cut); the block ends before the invoice details column
  const billToWidth = 280;
  const billTo = [
    { text: customer.name, bold: true, size: 11 },
    { text: customer.street },
    { text: customer.cityLine },
    customer.state && { text: inv.isGst ? `State: ${customer.state.name} (Code ${customer.state.code})` : customer.state.name },
    customer.phone && { text: `Mobile: ${customer.phone}` },
    inv.isGst && { text: `GSTIN: ${customer.gstin || "Unregistered"}`, bold: true },
  ].filter((l) => l && l.text);
  for (const line of billTo) {
    doc.fillColor(BRAND.slate).font(line.bold ? "Helvetica-Bold" : "Helvetica").fontSize(line.size || 10);
    doc.text(line.text, PAGE.marginX, leftY, { width: billToWidth, lineGap: 1.5 });
    leftY = doc.y + 3;
  }

  // Invoice number / date
  const rightX = 330;
  let rightY = 154;
  const meta = [
    ["Invoice Number:", inv.number],
    ["Invoice Date:", formatDate(inv.date)],
    inv.isGst ? ["Place of Supply:", inv.placeOfSupply ? `${inv.placeOfSupply.name} (${inv.placeOfSupply.code})` : "-"] : ["Due Date:", formatDate(inv.date)],
  ];
  const valueWidth = PAGE.width - PAGE.marginX - rightX - 100;
  for (const [label, value] of meta) {
    doc.fillColor(BRAND.slate).font("Helvetica-Bold").fontSize(10).text(label, rightX, rightY, { width: 100 });
    doc.font("Helvetica").text(value, rightX + 100, rightY, { width: valueWidth, align: "right" });
    rightY = Math.max(rightY + 20, doc.y + 6);
  }

  // A long Bill To (address, state, GSTIN) pushes the rule down
  const ruleY = Math.max(246, leftY + 4, rightY + 4);
  drawRule(doc, ruleY);
  return ruleY + 18;
};

// Column layout: GST sales get HSN / SAC and GST % columns
const columns = (isGst) => (isGst
  ? [
    { key: "name", label: "ITEM", x: 8, w: 186, align: "left" },
    { key: "hsn", label: "HSN/SAC", x: 194, w: 58, align: "center" },
    { key: "qty", label: "QTY", x: 252, w: 48, align: "center" },
    { key: "rate", label: "UNIT PRICE", x: 300, w: 74, align: "center" },
    { key: "gst", label: "GST", x: 374, w: 40, align: "center" },
    { key: "amount", label: "AMOUNT", x: 414, w: 105, align: "right" },
  ]
  : [
    { key: "name", label: "ITEM", x: 8, w: 210, align: "left" },
    { key: "qty", label: "QUANTITY", x: 218, w: 72, align: "center" },
    { key: "rate", label: "UNIT PRICE", x: 300, w: 94, align: "center" },
    { key: "amount", label: "TOTAL", x: 400, w: 119, align: "right" },
  ]);

const drawTableHeader = (doc, y, cols) => {
  const width = PAGE.width - PAGE.marginX * 2;
  doc.rect(PAGE.marginX, y, width, 28).fill(BRAND.blue);
  doc.fillColor("#ffffff").font("Helvetica-Bold").fontSize(10);
  for (const c of cols) doc.text(c.label, PAGE.marginX + c.x, y + 9, { width: c.w, align: c.align });
};

const drawItemsTable = (doc, inv, startY) => {
  const cols = columns(inv.isGst);
  const nameCol = cols.find((c) => c.key === "name");
  const x = PAGE.marginX;
  const width = PAGE.width - PAGE.marginX * 2;
  let y = startY;
  drawTableHeader(doc, y, cols);
  y += 28;

  inv.items.forEach((item, index) => {
    // Bill text (e.g. "Wallet Recharge : RC Verification"): one line, qty 1, priced at the line amount
    const lump = Boolean(item.billText);
    const cells = {
      name: lump ? item.billText : item.vehicleNo ? `${item.itemName} (${item.vehicleNo})` : item.itemName,
      hsn: item.hsnSac || "-",
      qty: lump ? "1" : `${formatQty(item.quantity)}${item.unit ? ` ${item.unit}` : ""}`,
      rate: formatCurrency(lump ? item.amount : item.rate),
      gst: `${item.taxRate || 0}%`,
      // Before GST on a GST sale (the column adds up to the subtotal)
      amount: formatCurrency(inv.isGst ? item.amount : item.total),
    };
    // A long item name wraps onto a second line (at most two)
    doc.font("Helvetica").fontSize(10);
    const twoLines = doc.heightOfString(cells.name, { width: nameCol.w }) > 14;
    const rowHeight = twoLines ? 34 : 22;
    if (y + rowHeight > 570) {
      doc.addPage({ margin: 0 });
      drawOuterFrame(doc);
      drawTableHeader(doc, PAGE.marginY, cols);
      y = PAGE.marginY + 28;
    }
    doc.rect(x, y, width, rowHeight).fill(index % 2 === 0 ? "#ffffff" : BRAND.zebra);
    doc.fillColor(BRAND.slate).font("Helvetica").fontSize(10);
    for (const c of cols) {
      if (c.key === "name" && twoLines) {
        doc.text(cells.name, x + c.x, y + 5, { width: c.w, align: c.align, height: 26, ellipsis: true });
      } else {
        doc.text(cells[c.key], x + c.x, y + (twoLines ? 12 : 6), { width: c.w, align: c.align, height: 12, ellipsis: true, lineBreak: false });
      }
    }
    drawRule(doc, y + rowHeight, x, x + width, BRAND.line);
    y += rowHeight;
  });
  return y + 12;
};

// Rows above the Grand Total bar
const taxRows = (inv) => {
  if (!inv.isGst) return [];
  if (inv.interState) return [["IGST:", inv.tax.igst]];
  return [["CGST:", inv.tax.cgst], ["SGST:", inv.tax.sgst]];
};
// Height drawTotals takes, plus the amount-in-words line under it
const totalsHeight = (inv) => 20 * (1 + taxRows(inv).length) + 36 + (inv.paid > 0 ? 38 : 0);

const drawTotals = (doc, inv, y) => {
  const labelX = 336;
  const valueX = 450;
  const w = 110;
  const rows = [["Subtotal:", inv.subtotal], ...taxRows(inv)];
  for (const [label, value] of rows) {
    doc.fillColor(BRAND.slate).font("Helvetica").fontSize(10.5)
      .text(label, labelX, y, { width: 92, align: "right" })
      .text(formatCurrency(value), valueX, y, { width: w, align: "right" });
    drawRule(doc, y + 15, labelX, PAGE.width - PAGE.marginX, BRAND.line);
    y += 20;
  }

  doc.rect(labelX - 12, y, 236, 28).fill(BRAND.totalBg);
  doc.fillColor("#ffffff").font("Helvetica-Bold").fontSize(12)
    .text("Grand Total:", labelX, y + 9, { width: 98, align: "right" })
    .text(formatCurrency(inv.total), valueX, y + 9, { width: w, align: "right" });
  y += 36;

  if (inv.paid > 0) {
    doc.fillColor(BRAND.slate).font("Helvetica").fontSize(10.5)
      .text("Paid:", labelX, y, { width: 92, align: "right" })
      .text(formatCurrency(inv.paid), valueX, y, { width: w, align: "right" });
    drawRule(doc, y + 15, labelX, PAGE.width - PAGE.marginX, BRAND.line);
    doc.fillColor(inv.due > 0 ? "#b91c1c" : "#15803d").font("Helvetica-Bold").fontSize(11)
      .text("Balance Due:", labelX - 20, y + 21, { width: 112, align: "right" })
      .text(formatCurrency(inv.due), valueX, y + 21, { width: w, align: "right" });
    y += 38;
  }
  return y;
};

const drawBankAndQr = (doc, inv, qrBuffer, y) => {
  const { profile } = inv;
  const leftX = PAGE.marginX;
  const rightX = 410;
  drawRule(doc, y);

  doc.fillColor(BRAND.blue).font("Helvetica-Bold").fontSize(12).text("BANK DETAILS:", leftX, y + 14);
  // Only what is filled in Settings
  const rows = [
    ["Account Name:", profile.accountHolder],
    ["Bank Name:", profile.bankName],
    ["Account Number:", profile.accountNumber],
    ["IFSC Code:", profile.ifsc],
    ["UPI ID:", profile.upiId],
  ].filter(([, value]) => value);
  let rowY = y + 36;
  for (const [label, value] of rows) {
    doc.fillColor(BRAND.slate).font("Helvetica-Bold").fontSize(10).text(label, leftX, rowY, { width: 120 })
      .font("Helvetica").text(value, leftX + 122, rowY, { width: 230 });
    rowY += 18;
  }
  drawRule(doc, y + 132, leftX, 390, BRAND.line);

  // UPI QR asks for what is still due; a paid invoice says so instead. No UPI ID: nothing to scan
  if (!qrBuffer && inv.due > 0) return;
  doc.rect(rightX, y + 12, 118, 106).lineWidth(1).strokeColor(BRAND.line).stroke();
  if (qrBuffer) {
    doc.image(qrBuffer, rightX + 14, y + 17, { width: 90, height: 90 });
    doc.fillColor(BRAND.muted).font("Helvetica").fontSize(6.5).text("GPay · PhonePe · Paytm · any UPI app", rightX, y + 109, { width: 118, align: "center" });
  } else {
    doc.fillColor("#15803d").font("Helvetica-Bold").fontSize(14).text("PAID", rightX + 10, y + 58, { width: 98, align: "center" });
  }
  doc.rect(rightX, y + 118, 118, 22).fill(BRAND.blue);
  doc.fillColor("#ffffff").font("Helvetica-Bold").fontSize(10)
    .text(qrBuffer ? `Scan to Pay ${formatCurrency(inv.due)}` : "Fully Paid", rightX, y + 125, { width: 118, align: "center" });
};

const drawFooter = (doc, inv) => {
  drawRule(doc, 684);
  doc.fillColor(BRAND.slate).font("Helvetica-Oblique").fontSize(20)
    .text("Thank you for your business!", 0, 696, { width: PAGE.width, align: "center" });
  doc.fillColor(BRAND.muted).font("Helvetica").fontSize(8)
    .text(`For ${inv.profile.name}  ·  This is a computer generated invoice.`, 0, 724, { width: PAGE.width, align: "center" });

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

/**
 * Writes the invoice PDF to `out` (e.g. the HTTP response).
 * sale: the sale with party populated; user: the business; paid: money received against it so far.
 */
const writeSaleInvoicePdf = async (out, { sale, user, paid }) => {
  const party = sale.party || {};
  const isGst = Boolean(sale.isGst || sale.taxAmount > 0);
  const customerGstin = isGst ? sale.partyGstin || party.gstin || "" : "";
  const seller = stateOf(sellerState(user));
  // Saved on the sale since place of supply was added; older sales: from the GSTINs
  const buyer = stateOf(sale.placeOfSupply) || stateOf(stateOfGstin(customerGstin));
  const interState = sale.placeOfSupply ? Boolean(sale.interState) : Boolean(seller && buyer && seller.code !== buyer.code);
  const tax = sale.placeOfSupply ? { cgst: round2(sale.cgst), sgst: round2(sale.sgst), igst: round2(sale.igst) } : splitTax(sale.taxAmount, interState);
  // Address as billed, else the party's current one
  const billed = sale.billingAddress?.address || sale.billingAddress?.state ? sale.billingAddress : party;
  // Street on its own line(s), then "City - PIN"; the state gets its own line
  const street = String(billed.address || "").replace(/\s*\n\s*/g, ", ").trim();
  const cityLine = [billed.city, billed.pincode].filter(Boolean).join(" - ");
  const total = round2(sale.totalAmount);
  const inv = {
    isGst,
    number: sale.invoiceNo,
    date: sale.saleDate,
    items: sale.items || [],
    subtotal: round2(sale.subtotal),
    taxAmount: round2(sale.taxAmount),
    total,
    // An advance beyond this bill is not shown on the invoice
    paid: round2(Math.min(total, paid)),
    due: round2(Math.max(0, total - paid)),
    // Different states: IGST. Same state (or unknown): CGST + SGST
    interState,
    tax,
    placeOfSupply: buyer || seller,
    customer: {
      name: party.name || "Customer",
      phone: party.mobile,
      street,
      cityLine,
      state: stateOf(billed.state) || buyer,
      gstin: customerGstin,
    },
    profile: {
      name: user.name || "Business",
      email: user.email,
      phone: user.mobile,
      address: user.address ? user.address.replace(/\s*\n\s*/g, ", ") : "",
      gstin: user.gstin,
      logo: logoBuffer(user.logo),
      accountHolder: user.accountHolder,
      bankName: user.bankName,
      accountNumber: user.accountNumber,
      ifsc: user.ifsc,
      upiId: user.upiId,
    },
  };

  // Unticked on the sale, or no bank / UPI details in Settings: the whole block is left out
  const showBank = sale.showBankDetails !== false && Boolean(inv.profile.bankName || inv.profile.accountNumber || inv.profile.upiId);
  const qrBuffer = showBank && inv.profile.upiId && inv.due > 0
    ? await QRCode.toBuffer(upiUrl({ upiId: inv.profile.upiId, name: inv.profile.name, amount: inv.due, invoiceNo: inv.number }), { margin: 1, width: 220 })
    : null;

  const doc = new PDFDocument({ size: "A4", margin: 0, info: { Title: `${inv.number} ${inv.customer.name}`, Author: inv.profile.name } });
  doc.pipe(out);

  drawOuterFrame(doc);
  let y = drawHeader(doc, inv);
  y = drawItemsTable(doc, inv, y);

  // Totals on the right with amount in words and notes beside them; then the bank block, which sits
  // just above the footer (y 540 to 680; without it the totals may use that space). If it all doesn't fit, it goes on a new page.
  const notes = String(sale.notes || "").trim();
  const sideHeight = 40 + (notes ? 44 : 0);
  const BANK_TOP = 540;
  if (y + Math.max(totalsHeight(inv), sideHeight) + 4 > (showBank ? BANK_TOP : 680)) {
    doc.addPage({ margin: 0 });
    drawOuterFrame(doc);
    y = PAGE.marginY + 24;
  }
  const top = y;
  y = drawTotals(doc, inv, y);

  doc.fillColor(BRAND.blue).font("Helvetica-Bold").fontSize(9.5).text("Amount in words:", PAGE.marginX, top, { width: 270 });
  doc.fillColor(BRAND.slate).font("Helvetica").fontSize(9).text(amountInWords(inv.total), PAGE.marginX, top + 14, { width: 270, height: 24, ellipsis: true });
  if (notes) {
    doc.fillColor(BRAND.blue).font("Helvetica-Bold").fontSize(9.5).text("Notes:", PAGE.marginX, top + 44);
    doc.fillColor(BRAND.slate).font("Helvetica").fontSize(9).text(notes, PAGE.marginX, top + 58, { width: 270, height: 24, ellipsis: true });
  }

  if (showBank) drawBankAndQr(doc, inv, qrBuffer, BANK_TOP);
  drawFooter(doc, inv);
  doc.end();
};

module.exports = {
  writeSaleInvoicePdf,
  // Shared with the quotation PDF so both documents look alike
  PAGE, BRAND, drawOuterFrame, drawRule, formatCurrency, formatQty, formatDate, amountInWords, logoBuffer,
};
