const mongoose = require("mongoose");

// A head the business spends on: Hosting & Servers, Domains, Salaries ...
const expenseTypeSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    name: { type: String, required: true, trim: true },
    description: { type: String, trim: true, default: "" },
  },
  { timestamps: true }
);

expenseTypeSchema.index({ userId: 1, name: 1 }, { unique: true, collation: { locale: "en", strength: 2 } });

module.exports = mongoose.models.ExpenseType || mongoose.model("ExpenseType", expenseTypeSchema);
