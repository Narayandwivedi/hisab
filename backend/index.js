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

app.get("/", (req, res) => res.json({ message: "Backend is running", database: mongoose.connection.readyState === 1 ? "connected" : "not connected" }));

// Until MongoDB is connected (and the start-up migrations ran), say so plainly instead of failing each request
let dbReady = false;
let dbError = "";
app.use("/api", (req, res, next) => {
  if (dbReady && mongoose.connection.readyState === 1) return next();
  res.status(503).json({ message: `Database is not connected${dbError ? ` (${dbError})` : ""}. Start the MongoDB service and try again.` });
});

app.use("/api/users", require("./routes/authRoutes"));
app.use("/api/items", require("./routes/itemRoutes"));
app.use("/api/units", require("./routes/unitRoutes"));
app.use("/api/parties", require("./routes/partyRoutes"));
app.use("/api/accounts", require("./routes/accountRoutes"));
app.use("/api/purchases", require("./routes/purchaseRoutes"));
app.use("/api/sales", require("./routes/saleRoutes"));
app.use("/api/quotations", require("./routes/quotationRoutes"));
app.use("/api/receipts", require("./routes/receiptRoutes"));
app.use("/api/payments", require("./routes/paymentRoutes"));
app.use("/api/expenses", require("./routes/expenseRoutes"));
app.use("/api/expense-types", require("./routes/expenseTypeRoutes"));
app.use("/api/reports", require("./routes/reportRoutes"));
app.use("/api/voice", require("./routes/voiceRoutes"));
app.use("/api/attachments", require("./routes/attachmentRoutes"));
app.use("/api/leads", require("./routes/leadRoutes"));
app.use("/api/activity-log", require("./routes/activityLogRoutes"));
app.use("/api/documents", require("./routes/documentRoutes"));
app.use("/api/notes", require("./routes/noteRoutes"));
app.use("/api/public/documents", require("./routes/publicDocumentRoutes"));

// Anything thrown inside a route ends here
app.use((err, req, res, next) => {
  // Two requests racing past an "already exists" check hit the unique index instead
  if (err.code === 11000) return res.status(409).json({ message: "This record already exists" });
  const status = err.status || (err.name === "ValidationError" || err.name === "CastError" ? 400 : 500);
  if (status >= 500) console.error(`${req.method} ${req.originalUrl} failed:`, err);
  res.status(status).json({ message: err.message || "Something went wrong" });
});

mongoose.connection.on("disconnected", () => { if (dbReady) console.error("MongoDB disconnected"); });
mongoose.connection.on("reconnected", () => console.log("MongoDB reconnected"));

// Keeps trying, so the server comes good on its own once MongoDB is started
const connectDb = async () => {
  try {
    await mongoose.connect(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 5000 });
    console.log("MongoDB connected");
    await require("./utils/migrateSales")();
    await require("./utils/migratePaidWithBill")();
    await require("./utils/migratePurchaseNumbers")();
    dbError = "";
    dbReady = true;
  } catch (error) {
    dbError = error.message;
    console.error(`MongoDB connection failed: ${error.message}. Is the MongoDB service running? Retrying in 5s...`);
    await mongoose.disconnect().catch(() => {});
    setTimeout(connectDb, 5000);
  }
};

const start = () => {
  if (!process.env.MONGODB_URI) throw new Error("MONGODB_URI is missing in .env");
  if (!process.env.JWT_SECRET) throw new Error("JWT_SECRET is missing in .env");
  app.listen(PORT, () => console.log(`Server running on port ${PORT}`));
  connectDb();
};

try {
  start();
} catch (error) {
  console.error("Failed to start server:", error.message);
  process.exit(1);
}
