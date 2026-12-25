const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const User = require("../models/User");
const Account = require("../models/Account");
const { AUTH_COOKIE_NAME } = require("../middleware/auth");
const { ensureDefaultUnits } = require("./unitController");
const { ensureDefaultExpenseTypes } = require("./expenseController");
const { HttpError } = require("../utils/helpers");
const { recordActivity } = require("../utils/activityLog");
const { isStateCode, stateName, stateOfGstin, sellerState } = require("../utils/gstStates");

const GSTIN_RE = /^[0-9]{2}[A-Z0-9]{13}$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const cookieOptions = () => {
  const production = process.env.NODE_ENV === "production";
  return { httpOnly: true, secure: production, sameSite: production ? "none" : "lax", maxAge: 7 * 24 * 60 * 60 * 1000, path: "/" };
};

const publicUser = (user) => ({
  id: user._id,
  name: user.name,
  mobile: user.mobile,
  email: user.email,
  address: user.address,
  gstin: user.gstin,
  state: sellerState(user),
  logo: user.logo,
  accountHolder: user.accountHolder,
  bankName: user.bankName,
  accountNumber: user.accountNumber,
  ifsc: user.ifsc,
  upiId: user.upiId,
});

const signIn = (res, user) => {
  const token = jwt.sign({ id: user._id }, process.env.JWT_SECRET, { expiresIn: "7d" });
  res.cookie(AUTH_COOKIE_NAME, token, cookieOptions());
};

const register = async (req, res) => {
  const name = String(req.body.name || "").trim();
  const mobile = String(req.body.mobile || "").trim();
  const email = String(req.body.email || "").trim().toLowerCase();
  const password = String(req.body.password || "");
  if (!name || !mobile || !password) throw new HttpError("Business name, mobile number and password are required");
  if (password.length < 6) throw new HttpError("Password must be at least 6 characters");
  if (email && !EMAIL_RE.test(email)) throw new HttpError("Enter a valid email address");
  if (await User.exists({ mobile })) throw new HttpError("This mobile number already has an account", 409);
  // Email is also a sign-in id, so two accounts must not share one
  if (email && (await User.exists({ email }))) throw new HttpError("This email already has an account", 409);

  const user = await User.create({ name, mobile, email, password: await bcrypt.hash(password, 10) });
  // Every account starts with a Cash account so money entries can be made straight away
  await Account.create({ userId: user._id, name: "Cash", type: "cash", isDefault: true });
  // ...and the usual units (API call, Licence, Month ...)
  await ensureDefaultUnits(user._id);
  await ensureDefaultExpenseTypes(user._id);
  // No session here: the new user signs in on the Login page
  res.status(201).json({ message: "Account created. Please sign in.", user: publicUser(user) });
};

const login = async (req, res) => {
  const login = String(req.body.login || "").trim().toLowerCase();
  const password = String(req.body.password || "");
  if (!login || !password) throw new HttpError("Enter your mobile number or email and your password");
  const user = await User.findOne({ $or: [{ mobile: login }, { email: login }] }).select("+password");
  if (!user || !(await bcrypt.compare(password, user.password))) {
    // A wrong password on a real account is worth knowing about
    if (user) recordActivity(req, { userId: user._id, action: "login_failed", entityName: user.name, summary: `Wrong password tried for ${login}` });
    throw new HttpError("Wrong mobile / email or password", 401);
  }
  signIn(res, user);
  recordActivity(req, { userId: user._id, action: "login", entityName: user.name, summary: "Signed in" });
  res.json({ user: publicUser(user) });
};

const logout = (req, res) => {
  // Not behind the auth middleware: read the account from the cookie, if it is still valid
  try {
    const token = req.cookies?.[AUTH_COOKIE_NAME];
    if (token) recordActivity(req, { userId: jwt.verify(token, process.env.JWT_SECRET).id, action: "logout", summary: "Signed out" });
  } catch {
    // expired or no session: nothing to log
  }
  res.clearCookie(AUTH_COOKIE_NAME, { ...cookieOptions(), maxAge: undefined });
  res.json({ message: "Signed out" });
};

const current = async (req, res) => {
  const user = await User.findById(req.userId);
  if (!user) throw new HttpError("Account not found", 401);
  res.json({ user: publicUser(user) });
};

const updateProfile = async (req, res) => {
  const user = await User.findById(req.userId);
  if (!user) throw new HttpError("Account not found", 404);
  for (const field of ["name", "email", "address", "gstin", "state", "accountHolder", "bankName", "accountNumber", "ifsc", "upiId"]) {
    if (req.body[field] !== undefined) user[field] = String(req.body[field]).trim();
  }
  if (req.body.logo !== undefined) {
    const logo = String(req.body.logo || "");
    if (logo && !/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(logo)) throw new HttpError("Logo must be a PNG, JPG or WebP image");
    if (logo.length > 700000) throw new HttpError("Logo is too big. Use a smaller image.");
    user.logo = logo;
  }
  if (!user.name) throw new HttpError("Business name is required");
  if (user.upiId && !/^[\w.\-]{2,}@[a-zA-Z]{2,}$/.test(user.upiId)) throw new HttpError("UPI ID should look like name@bank");
  if (user.gstin && !GSTIN_RE.test(user.gstin.toUpperCase())) throw new HttpError("GSTIN should be 15 characters, e.g. 22AAAAA0000A1Z5");
  // State: from the GSTIN when there is one (they must agree), else what was chosen
  const gstinState = stateOfGstin(user.gstin);
  if (user.state && !isStateCode(user.state)) throw new HttpError("Choose your state from the list");
  if (gstinState && user.state && user.state !== gstinState) throw new HttpError(`Your GSTIN is from ${stateName(gstinState)}, so your state must be ${stateName(gstinState)}`);
  if (gstinState) user.state = gstinState;
  await user.save();
  res.json({ user: publicUser(user) });
};

module.exports = { register, login, logout, current, updateProfile };
