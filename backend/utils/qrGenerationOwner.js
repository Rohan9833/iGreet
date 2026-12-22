const MR = require("../models/MR");

const INITIAL_MR_CREDITS = 120;

const chargeQrGenerationOwner = async (qr, creditCost, mrId = null) => {
  const ownerMrId = qr?.assignedByMr || mrId;
  if (!ownerMrId || (qr && (qr.status !== "assigned" || !ownerMrId))) {
    throw Object.assign(new Error("A valid MR account is required."), { status: 401 });
  }

  // Older MR records may have been created before the credits field existed.
  // Initialize only missing/null balances; never reset a real zero balance.
  await MR.updateOne(
    { _id: ownerMrId, $or: [{ credits: { $exists: false } }, { credits: null }] },
    { $set: { credits: INITIAL_MR_CREDITS } },
  );

  const mr = await MR.findOneAndUpdate(
    { _id: ownerMrId, credits: { $gte: creditCost } },
    { $inc: { credits: -creditCost } },
    { new: true },
  );

  if (!mr) {
    const current = await MR.findById(ownerMrId).select("credits");
    if (!current) throw Object.assign(new Error("MR account not found."), { status: 404 });
    throw Object.assign(new Error("You do not have enough credits to generate this item."), {
      status: 402,
      credits: current.credits ?? 0,
      requiredCredits: creditCost,
    });
  }

  return { ownerType: "mr", ownerId: mr._id, credits: mr.credits };
};

const refundQrGenerationOwner = async (owner, creditCost) => {
  if (!owner?.ownerId) return;
  await MR.updateOne({ _id: owner.ownerId }, { $inc: { credits: creditCost } });
};

module.exports = { chargeQrGenerationOwner, refundQrGenerationOwner };
