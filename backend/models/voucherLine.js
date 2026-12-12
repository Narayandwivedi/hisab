const mongoose = require("mongoose");

// One line of a purchase or a sale: 1000 x "WhatsApp API call" @ Rs 2
const voucherLineSchema = new mongoose.Schema(
  {
    item: { type: mongoose.Schema.Types.ObjectId, ref: "Item", required: true },
    itemName: { type: String, required: true, trim: true },
    unit: { type: String, trim: true, default: "" },
    // Sale only: text printed on the invoice instead of the item, as one line of qty 1 for the line amount
    // (e.g. "Wallet Recharge : RC Verification"). The real quantity stays recorded on the line.
    billText: { type: String, trim: true, default: "" },
    // HSN / SAC code of the item when the bill was made (printed on GST invoices)
    hsnSac: { type: String, trim: true, default: "" },
    quantity: { type: Number, required: true, min: 0 },
    rate: { type: Number, required: true, min: 0 },
    taxRate: { type: Number, default: 0, min: 0 },
    // quantity x rate, before tax
    amount: { type: Number, required: true, min: 0 },
    taxAmount: { type: Number, default: 0, min: 0 },
    // amount + taxAmount
    total: { type: Number, required: true, min: 0 },
    // Commission / broker work (sale lines only): the supplier who does the work, their rate per unit and
    // their total. Our commission on the line = amount - costAmount.
    agent: { type: mongoose.Schema.Types.ObjectId, ref: "Party", default: undefined },
    costRate: { type: Number, min: 0, default: undefined },
    costAmount: { type: Number, min: 0, default: undefined },
    // Commission work on a vehicle (fitness, job work): the customer's vehicle number(s), e.g. "CG04AB1234"
    vehicleNo: { type: String, trim: true, uppercase: true, default: undefined },
  },
  { _id: false }
);

module.exports = voucherLineSchema;
