// GST state / UT codes (the first two digits of a GSTIN). 97 = Other Territory, for GST returns.
const GST_STATES = {
  "01": "Jammu & Kashmir", "02": "Himachal Pradesh", "03": "Punjab", "04": "Chandigarh", "05": "Uttarakhand",
  "06": "Haryana", "07": "Delhi", "08": "Rajasthan", "09": "Uttar Pradesh", "10": "Bihar", "11": "Sikkim",
  "12": "Arunachal Pradesh", "13": "Nagaland", "14": "Manipur", "15": "Mizoram", "16": "Tripura", "17": "Meghalaya",
  "18": "Assam", "19": "West Bengal", "20": "Jharkhand", "21": "Odisha", "22": "Chhattisgarh", "23": "Madhya Pradesh",
  "24": "Gujarat", "26": "Dadra & Nagar Haveli and Daman & Diu", "27": "Maharashtra", "29": "Karnataka", "30": "Goa",
  "31": "Lakshadweep", "32": "Kerala", "33": "Tamil Nadu", "34": "Puducherry", "35": "Andaman & Nicobar Islands",
  "36": "Telangana", "37": "Andhra Pradesh", "38": "Ladakh", "97": "Other Territory",
};

const isStateCode = (code) => Object.prototype.hasOwnProperty.call(GST_STATES, String(code || ""));
const stateName = (code) => GST_STATES[String(code || "")] || "";

// State code from a GSTIN, or "" when it has none / an unknown one
const stateOfGstin = (gstin) => {
  const code = String(gstin || "").trim().slice(0, 2);
  return isStateCode(code) ? code : "";
};

// The business's own state: what Settings says, else its GSTIN
const sellerState = (user) => (isStateCode(user?.state) ? String(user.state) : stateOfGstin(user?.gstin));

// Splits the GST of a sale: same state -> CGST + SGST (half each), different states -> IGST
const splitTax = (taxAmount, interState) => {
  const tax = Math.round(Number(taxAmount || 0) * 100) / 100;
  if (interState) return { cgst: 0, sgst: 0, igst: tax };
  const cgst = Math.round((tax / 2) * 100) / 100;
  return { cgst, sgst: Math.round((tax - cgst) * 100) / 100, igst: 0 };
};

module.exports = { GST_STATES, isStateCode, stateName, stateOfGstin, sellerState, splitTax };
