# Expense Management

Purchases, sales, Money Received and Money Paid for a software / services business
(built the same way as Crusher Book and Accounts).

## Run
1. MongoDB running locally (`mongodb://127.0.0.1:27017/expense_management`, set in `backend/.env`)
2. Backend: `cd backend && npm install && npm start`  → http://localhost:5002
3. Frontend: `cd frontend && npm install && npm run dev` → http://localhost:5180

Change `JWT_SECRET` in `backend/.env` before going live.

## How it works
- **Items & Services**: what you buy/sell. Type service or goods, unit (API call, licence, month…),
  purchase rate, sale rate, GST. "Keep a balance" tracks how many are left (bought − sold).
  Example: WhatsApp API call, buy ₹2, sell ₹3 → buy 1000, sell 600 → 400 left, profit ₹600.
  Each item is one of three kinds:
  - *We buy it and resell* (API calls): bought in bulk, sold in parts, with stock.
  - *Our own product* (RTO Sarthi): only sold, no purchase rate, no stock limit.
  - *Commission / broker work* (vehicle fitness): on the sale line you also pick the supplier who does the
    work and their rate. The supplier's purchase bill is made automatically from the sale (one per supplier),
    and the commission (our rate − supplier rate) counts as profit exactly, apart from normal average cost.
    Edit or delete such a bill through its sale.
- **Purchases / Sales**: multi-line bills. "Paid now" / "Received now" creates a linked
  Money Paid / Money Received entry automatically.
- **Money Received / Money Paid**: payments from customers / to suppliers, optionally against a bill
  (can't exceed what's pending).
- **Parties**: customers and suppliers with running balance and a full statement.
- **Cash & Bank**: accounts with balance = opening + received − paid, and a ledger.
- **Dashboard**: sales, purchases, profit (at average buying cost), receivables, payables, balances.
- **Voice Entry** (mic button, bottom-right on every page): speak or type one entry in English or Hindi,
  e.g. "RTO Sarthi sale 1, 5000 rs, all paid" or "रमेश से 2000 कैश मिले". Groq Whisper turns speech into text,
  a Groq LLM turns it into a sale / purchase / money received / money paid / expense using your own item,
  party, account and expense-type names. When it has everything it saves straight away (with Undo);
  otherwise it shows the filled form to finish. A sale with no customer named goes to "Cash Customer".
  Needs `GROQ_API_KEY` in `backend/.env` (free key: https://console.groq.com/keys). Optional `GROQ_MODEL`, `GROQ_STT_MODEL`.
