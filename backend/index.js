const path = require("path");
require("dotenv").config({ path: path.join(__dirname, ".env") });

const express = require("express");
const cookieParser = require("cookie-parser");
const cors = require("cors");
const mongoose = require("mongoose");
// Before any model is loaded: it adds the activity log hooks to every model
require("./utils/activityLog").install();
const requestContext = require("./utils/requestContext");

const app = express();
const PORT = process.env.PORT || 5002;
const origins = String(process.env.CLIENT_ORIGINS || "http://localhost:5180")
  .split(",")
  .map((o) => o.trim())
  .filter(Boolean);

app.use(cors({ origin: origins, credentials: true }));
app.use(cookieParser());
// 1 MB so a business logo (sent as an image data URL) fits
app.use(express.json({ limit: "1mb" }));
// Who is making each request (account, IP, device), for the activity log
app.use(requestContext.track);

app.get("/", (req, res) => res.json({ message: "Backend is running" }));

app.use("/api/users", require("./routes/authRoutes"));
app.use("/api/items", require("./routes/itemRoutes"));
app.use("/api/units", require("./routes/unitRoutes"));
app.use("/api/parties", require("./routes/partyRoutes"));
app.use("/api/accounts", require("./routes/accountRoutes"));
app.use("/api/purchases", require("./routes/purchaseRoutes"));
app.use("/api/sales", require("./routes/saleRoutes"));
app.use("/api/receipts", require("./routes/receiptRoutes"));
app.use("/api/payments", require("./routes/paymentRoutes"));
app.use("/api/expenses", require("./routes/expenseRoutes"));
app.use("/api/expense-types", require("./routes/expenseTypeRoutes"));
app.use("/api/reports", require("./routes/reportRoutes"));
app.use("/api/voice", require("./routes/voiceRoutes"));
app.use("/api/attachments", require("./routes/attachmentRoutes"));
app.use("/api/leads", require("./routes/leadRoutes"));
app.use("/api/activity-log", require("./routes/activityLogRoutes"));

// Anything thrown inside a route ends here
app.use((err, req, res, next) => {
  const status = err.status || (err.name === "ValidationError" || err.name === "CastError" ? 400 : 500);
  if (status >= 500) console.error(err);
  res.status(status).json({ message: err.message || "Something went wrong" });
});

const start = async () => {
  if (!process.env.MONGODB_URI) throw new Error("MONGODB_URI is missing in .env");
  await mongoose.connect(process.env.MONGODB_URI);
  console.log("MongoDB connected");
  await require("./utils/migrateSales")();
  await require("./utils/migratePaidWithBill")();
  app.listen(PORT, () => console.log(`Server running on port ${PORT}`));
};

start().catch((error) => {
  console.error("Failed to start server:", error.message);
  process.exit(1);
});
