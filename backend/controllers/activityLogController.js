const ActivityLog = require("../models/ActivityLog");
const { HttpError } = require("../utils/helpers");
const { ENTITIES } = require("../utils/activityLog");

const MAX_ITEMS = 2000;

// 'YYYY-MM-DD' as a day in India time -> Date (its first or last moment)
const istDate = (iso, endOfDay) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(iso || ""))) return null;
  const date = new Date(`${iso}T${endOfDay ? "23:59:59.999" : "00:00:00.000"}+05:30`);
  return Number.isNaN(date.getTime()) ? null : date;
};

/**
 * GET /api/activity-log?from=YYYY-MM-DD&to=YYYY-MM-DD : every logged action in those days, newest first.
 * GET /api/activity-log?entityId=<id> : the whole history of one record (any date).
 */
const list = async (req, res) => {
  const match = { userId: req.userId };
  if (req.query.entityId) {
    match.entityId = String(req.query.entityId);
  } else {
    const from = istDate(req.query.from, false);
    const to = istDate(req.query.to || req.query.from, true);
    if (!from || !to || from > to) throw new HttpError("Choose a valid date range");
    match.createdAt = { $gte: from, $lte: to };
  }

  const [items, total] = await Promise.all([
    ActivityLog.find(match).select("-record -userId").sort({ createdAt: -1, _id: -1 }).limit(MAX_ITEMS).lean(),
    ActivityLog.countDocuments(match),
  ]);

  res.json({
    items,
    total,
    truncated: total > items.length,
    // What each kind of record is called, for the filter
    entities: Object.fromEntries(Object.entries(ENTITIES).map(([key, cfg]) => [key, cfg.label])),
  });
};

module.exports = { list };
