const MR = require("../models/MR");

const chargeQrGenerationOwner = async (qr, creditCost) => {
  if (!qr || qr.status !== "assigned" || !qr.assignedByMr) {
    throw Object.assign(new Error("This QR code is not assigned to an MR."), { status: 409 });
  }
  const mr = await MR.findOneAndUpdate(
    { _id: qr.assignedByMr, credits: { $gte: creditCost } },
    { $inc: { credits: -creditCost } },
    { new: true },
  );
  if (!mr) {
    const current = await MR.findById(qr.assignedByMr).select("credits");
    if (!current) throw Object.assign(new Error("MR account not found."), { status: 404 });
    throw Object.assign(new Error("You do not have enough credits to generate this item."), {
      status: 402, credits: current.credits, requiredCredits: creditCost,
    });
  }
  return { ownerType: "mr", ownerId: mr._id, credits: mr.credits };
};

const refundQrGenerationOwner = async (owner, creditCost) => {
  if (!owner?.ownerId) return;
  await MR.updateOne({ _id: owner.ownerId }, { $inc: { credits: creditCost } });
};

module.exports = { chargeQrGenerationOwner, refundQrGenerationOwner };
