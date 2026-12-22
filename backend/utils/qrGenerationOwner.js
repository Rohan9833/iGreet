const Doctor = require("../models/Doctor");
const MR = require("../models/MR");

const chargeQrGenerationOwner = async (qr, creditCost) => {
  if (qr.doctor) {
    const doctor = await Doctor.findOneAndUpdate(
      { _id: qr.doctor, status: "active", credits: { $gte: creditCost } },
      { $inc: { credits: -creditCost } },
      { new: true },
    );

    if (!doctor) {
      const current = await Doctor.findById(qr.doctor).select("credits status");
      if (!current) throw Object.assign(new Error("Doctor not found."), { status: 404 });
      if (current.status !== "active") throw Object.assign(new Error("This doctor account is inactive."), { status: 403 });
      throw Object.assign(new Error("You do not have enough credits to create this video."), { status: 402, credits: current.credits, requiredCredits: creditCost });
    }

    return { ownerType: "doctor", ownerId: doctor._id, credits: doctor.credits };
  }

  if (qr.assignedByMr) {
    const mr = await MR.findOneAndUpdate(
      { _id: qr.assignedByMr, credits: { $gte: creditCost } },
      { $inc: { credits: -creditCost } },
      { new: true },
    );

    if (!mr) {
      const current = await MR.findById(qr.assignedByMr).select("credits");
      if (!current) throw Object.assign(new Error("MR account not found."), { status: 404 });
      throw Object.assign(new Error("You do not have enough credits to create this video."), { status: 402, credits: current.credits, requiredCredits: creditCost });
    }

    return { ownerType: "mr", ownerId: mr._id, credits: mr.credits };
  }

  throw Object.assign(new Error("This QR code is not assigned to an MR or doctor."), { status: 409 });
};

const refundQrGenerationOwner = async (owner, creditCost) => {
  if (!owner) return;
  const Model = owner.ownerType === "mr" ? MR : Doctor;
  await Model.updateOne({ _id: owner.ownerId }, { $inc: { credits: creditCost } });
};

module.exports = { chargeQrGenerationOwner, refundQrGenerationOwner };
