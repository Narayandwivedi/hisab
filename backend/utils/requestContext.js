const { AsyncLocalStorage } = require("async_hooks");

// Who is making the current request, available anywhere down the call (e.g. inside Mongoose hooks),
// so the activity log knows the account, IP and device without every controller passing it along.
const storage = new AsyncLocalStorage();

const clientIp = (req) =>
  String(req.headers["x-forwarded-for"] || "").split(",")[0].trim() || req.ip || req.socket?.remoteAddress || "";

// Starts the context. Mount after the body parsers: a parser that reads the body as a stream
// calls next() from a stream event, which would lose the context.
const track = (req, res, next) => {
  const store = {
    userId: null, // set by the auth middleware
    ip: clientIp(req),
    userAgent: String(req.headers["user-agent"] || "").slice(0, 300),
    method: req.method,
    path: String(req.originalUrl || "").split("?")[0],
  };
  req.activityContext = store;
  storage.run(store, next);
};

// Picks the context up again after middleware that reads a stream (multer, express.raw)
const restore = (req, res, next) => (req.activityContext ? storage.run(req.activityContext, next) : next());

const current = () => storage.getStore() || null;

module.exports = { track, restore, current, clientIp };
