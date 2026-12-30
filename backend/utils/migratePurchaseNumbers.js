// One-time upgrade, safe to run on every start.
// Purchases no longer get a number of their own. The old unique index on it must go: with it, only one
// purchase without a number could be saved. Numbers already stored on old purchases are left as they are.
const Purchase = require("../models/Purchase");

const INDEX = "userId_1_purchaseNumber_1";

const migratePurchaseNumbers = async () => {
  try {
    await Purchase.collection.dropIndex(INDEX);
    console.log("Purchase numbers: removed the old unique index");
  } catch (error) {
    // 26: no purchases collection yet, 27: index already gone
    if (error.code !== 26 && error.code !== 27) throw error;
  }
};

module.exports = migratePurchaseNumbers;
