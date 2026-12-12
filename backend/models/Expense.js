const mongoose = require("mongoose");

// Money spent running the business that nobody pays back: hosting for our own product,
// a domain for a new product, salaries, marketing ... It comes out of a cash / bank account
// and out of profit.
const expenseSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    expenseNumber: { type: Number, required: true, min: 1 },
    expenseDate: { type: Date, default: Date.now },
    expenseType: { type: mongoose.Schema.Types.ObjectId, ref: "ExpenseType", required: true },
    // Before GST
    amount: { type: Number, required: true, min: 0.01 },
    taxRate: { type: Number, default: 0, min: 0, max: 100 },
    taxAmount: { type: Number, default: 0, min: 0 },
    // amount + taxAmount: what left the account
    totalAmount: { type: Number, required: true, min: 0.01 },
    account: { type: mongoose.Schema.Types.ObjectId, ref: "Account", required: true },
    // Who was paid, e.g. Hostinger, GoDaddy (just a name)
    paidTo: { type: String, trim: true, default: "" },
    // Optional: the product this cost is for, e.g. RTO Sarthi, so its own profit can be seen
    item: { type: mongoose.Schema.Types.ObjectId, ref: "Item", default: null },
    reference: { type: String, trim: true, default: "" },
    notes: { type: String, trim: true, default: "" },
    // Optional files: a payment screenshot and the bill / invoice
    screenshot: { type: mongoose.Schema.Types.ObjectId, ref: "Attachment", default: null },
    invoiceFile: { type: mongoose.Schema.Types.ObjectId, ref: "Attachment", default: null },
  },
  { timestamps: true }
);

expenseSchema.index({ userId: 1, expenseNumber: 1 }, { unique: true });
expenseSchema.index({ userId: 1, expenseDate: -1 });

module.exports = mongoose.models.Expense || mongoose.model("Expense", expenseSchema);
