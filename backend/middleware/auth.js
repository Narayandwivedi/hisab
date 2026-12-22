const jwt = require("jsonwebtoken");

const AUTH_COOKIE_NAME = "em_auth_token";

const auth = (req, res, next) => {
  const token = req.cookies?.[AUTH_COOKIE_NAME] || req.headers.authorization?.split(" ")[1];
  if (!token) return res.status(401).json({ message: "Please sign in" });
  try {
    const decoded = jwt.verify(token, process.env.JWT_SECRET);
    req.userId = decoded.id;
    if (req.activityContext) req.activityContext.userId = decoded.id;
    return next();
  } catch {
    return res.status(401).json({ message: "Session expired. Please sign in again" });
  }
};

auth.AUTH_COOKIE_NAME = AUTH_COOKIE_NAME;
module.exports = auth;
