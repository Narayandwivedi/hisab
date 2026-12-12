const mongoose = require("mongoose");

const userSchema = new mongoose.Schema(
  {
    // Business name, shown in the sidebar and on invoices
    name: { type: String, required: true, trim: true },
    mobile: { type: String, required: true, trim: true, unique: true },
    email: { type: String, trim: true, lowercase: true, default: "" },
    password: { type: String, required: true, select: false },
    address: { type: String, trim: true, default: "" },
    gstin: { type: String, trim: true, uppercase: true, default: "" },
    // GST state code of the business, e.g. "22" for Chhattisgarh. Decides CGST + SGST or IGST on sales.
    state: { type: String, trim: true, default: "" },
    // Printed on invoices so customers know where to pay
    // Business logo as an image data URL (resized in the browser, kept small)
    logo: { type: String, default: "" },
    accountHolder: { type: String, trim: true, default: "" },
    bankName: { type: String, trim: true, default: "" },
    accountNumber: { type: String, trim: true, default: "" },
    ifsc: { type: String, trim: true, uppercase: true, default: "" },
    upiId: { type: String, trim: true, default: "" },
  },
  { timestamps: true }
);

module.exports = mongoose.models.User || mongoose.model("User", userSchema);
