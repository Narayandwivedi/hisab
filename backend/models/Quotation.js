const mongoose = require("mongoose");

// One line of a quotation: 12 x "CrusherBook licence" @ Rs 2,000, 10% off, 18% GST.
// The product / service is typed in; when it matches an item in Items, `item` links it (used when made into a sale).
const quotationLineSchema = new mongoose.Schema(
  {
    item: { type: mongoose.Schema.Types.ObjectId, ref: "Item", default: null },
    itemName: { type: String, required: true, trim: true },
    description: { type: String, trim: true, default: "" },
    hsnSac: { type: String, trim: true, default: "" },
    unit: { type: String, trim: true, default: "" },
    quantity: { type: Number, required: true, min: 0 },
    rate: { type: Number, required: true, min: 0 },
    // Discount in % of quantity x rate
    discount: { type: Number, default: 0, min: 0, max: 100 },
    discountAmount: { type: Number, default: 0, min: 0 },
    taxRate: { type: Number, default: 0, min: 0 },
    // Taxable amount: quantity x rate - discount
    amount: { type: Number, required: true, min: 0 },
    taxAmount: { type: Number, default: 0, min: 0 },
    // amount + taxAmount
    total: { type: Number, required: true, min: 0 },
  },
  { _id: false }
);

const quotationSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    // Running count per account (1, 2, 3 ...) and the printed number, e.g. "QT-0001"
    quotationNumber: { type: Number, required: true, min: 1 },
    quotationNo: { type: String, required: true },
    quotationDate: { type: Date, default: Date.now },
    validUntil: { type: Date, required: true },
    // The customer's own enquiry / PO reference
    referenceNo: { type: String, trim: true, default: "" },
    // Product / business quoted for: RTO Sarthi, CrusherBook ... or any other name
    business: { type: String, trim: true, default: "" },

    // An existing party, or none for someone who is not a customer yet
    party: { type: mongoose.Schema.Types.ObjectId, ref: "Party", default: null },
    // The customer as quoted (kept so later edits to the party don't change it)
    customerName: { type: String, required: true, trim: true },
    contactPerson: { type: String, trim: true, default: "" },
    customerMobile: { type: String, trim: true, default: "" },
    customerEmail: { type: String, trim: true, lowercase: true, default: "" },
    customerGstin: { type: String, trim: true, uppercase: true, default: "" },
    customerAddress: { type: String, trim: true, default: "" },
    // GST state codes, e.g. "22". Place of supply decides CGST + SGST (same state as us) or IGST.
    customerState: { type: String, trim: true, default: "" },
    placeOfSupply: { type: String, trim: true, default: "" },
    interState: { type: Boolean, default: false },

    items: { type: [quotationLineSchema], default: [] },
    totalQuantity: { type: Number, default: 0 },
    // Sum of quantity x rate, before discount
    subtotal: { type: Number, default: 0 },
    discountAmount: { type: Number, default: 0 },
    // subtotal - discount
    taxableAmount: { type: Number, default: 0 },
    taxAmount: { type: Number, default: 0 },
    cgst: { type: Number, default: 0 },
    sgst: { type: Number, default: 0 },
    igst: { type: Number, default: 0 },
    totalAmount: { type: Number, required: true, min: 0 },
    // Advance asked for with the order, and what is left after it
    advanceAmount: { type: Number, default: 0, min: 0 },
    balanceAmount: { type: Number, default: 0, min: 0 },

    status: { type: String, enum: ["draft", "sent", "accepted", "rejected"], default: "draft" },
    paymentTerms: { type: String, trim: true, default: "" },
    deliveryTerms: { type: String, trim: true, default: "" },
    validityText: { type: String, trim: true, default: "" },
    terms: { type: String, trim: true, default: "" },
    notes: { type: String, trim: true, default: "" },

    // The sale made from this quotation once it was accepted
    convertedSale: { type: mongoose.Schema.Types.ObjectId, ref: "Sale", default: null },
    convertedAt: { type: Date, default: null },
  },
  { timestamps: true }
);

quotationSchema.index({ userId: 1, quotationNumber: 1 }, { unique: true });
quotationSchema.index({ userId: 1, quotationDate: -1 });

module.exports = mongoose.models.Quotation || mongoose.model("Quotation", quotationSchema);
