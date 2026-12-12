const inr = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 2, minimumFractionDigits: 0 });
const qtyFmt = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 4 });

export const money = (value) => `₹${inr.format(Number(value || 0))}`;
export const qty = (value) => qtyFmt.format(Number(value || 0));

export const fmtDate = (value) => {
  if (!value) return '';
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
};

// YYYY-MM-DD in local time, for <input type="date">
export const toInputDate = (value = new Date()) => {
  const d = new Date(value);
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};

export const round2 = (value) => Math.round(Number(value || 0) * 100) / 100;

// Date range presets used by the list pages and the dashboard
export const rangePreset = (key) => {
  const now = new Date();
  const today = toInputDate(now);
  if (key === 'today') return { from: today, to: today };
  if (key === 'month') return { from: toInputDate(new Date(now.getFullYear(), now.getMonth(), 1)), to: today };
  if (key === 'lastMonth') {
    return {
      from: toInputDate(new Date(now.getFullYear(), now.getMonth() - 1, 1)),
      to: toInputDate(new Date(now.getFullYear(), now.getMonth(), 0)),
    };
  }
  if (key === 'fy') {
    // Indian financial year: 1 April to 31 March
    const startYear = now.getMonth() >= 3 ? now.getFullYear() : now.getFullYear() - 1;
    return { from: toInputDate(new Date(startYear, 3, 1)), to: today };
  }
  return { from: '', to: '' };
};
