const mongoose = require("mongoose");

// Something we buy and / or sell. For a software business this is mostly a service,
// e.g. "WhatsApp API call": bought 1000 at Rs 2 each, sold at Rs 3 each.
const itemSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    name: { type: String, required: true, trim: true },
    // service: software, API calls, subscriptions, support hours ... goods: physical things
    type: { type: String, enum: ["service", "goods"], default: "service" },
    // What one quantity is: API call, credit, SMS, licence, month, user, hour, pcs ...
    unit: { type: String, trim: true, default: "API call" },
    // true: we buy it from someone and resell it (API calls, SMS credits).
    // false: our own product / service, we only sell it (our software like RTO Sarthi, development, support):
    // no purchase rate, no stock limit, and it can't be picked on a purchase.
    isPurchased: { type: Boolean, default: true },
    // Commission / broker work: a customer's work passed to a supplier who does it (e.g. vehicle fitness).
    // On a sale line we also pick the supplier and their rate; our earning is the difference.
    // No stock, and no separate purchase entry: the supplier's bill is made from the sale.
    isCommission: { type: Boolean, default: false },
    // Usual buying and selling price per unit; the purchase / sale form starts with these
    purchaseRate: { type: Number, default: 0, min: 0 },
    saleRate: { type: Number, default: 0, min: 0 },
    // GST % on the item (0 when not billed with GST)
    taxRate: { type: Number, default: 0, min: 0, max: 100 },
    hsnSac: { type: String, trim: true, default: "" },
    // Keep a balance of how many are left (bought - sold). Turn off for things with no limit,
    // e.g. our own software licence or a development service.
    trackStock: { type: Boolean, default: true },
    // Quantity already in hand when the item was added
    openingStock: { type: Number, default: 0, min: 0 },
    description: { type: String, trim: true, default: "" },
  },
  { timestamps: true }
);

itemSchema.index({ userId: 1, name: 1 }, { unique: true });

module.exports = mongoose.models.Item || mongoose.model("Item", itemSchema);
