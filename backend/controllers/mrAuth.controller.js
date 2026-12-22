
const MR = require("../models/MR");
const {
  createMrToken,
  createDeviceToken,
  hashDeviceToken,
} = require("../middleware/mrAuth");
const QR = require("../models/QR");

const loginMr = async (req, res, next) => {
  try {
    const mrId = String(req.body.mrId || "").trim();
    const mrPassword = String(req.body.mrPassword || "");
    const qrToken = String(req.body.qrToken || "").trim();

    if (!mrId || !mrPassword) {
      return res.status(400).json({
        success: false,
        message: "MR ID and password are required.",
      });
    }

    const mr = await MR.findOne({
      mrId,
      role: "mr",
    });

    if (!mr || mr.mrPassword !== mrPassword) {
      return res.status(401).json({
        success: false,
        message: "Invalid MR ID or password.",
      });
    }

    if (!qrToken) {
      return res.status(400).json({ success: false, message: "QR token is required." });
    }

    const deviceToken = createDeviceToken();
    const qr = await QR.findOneAndUpdate(
      { token: qrToken, status: "unassigned" },
      {
        $set: {
          status: "assigned",
          assignedByMr: mr._id,
          assignedAt: new Date(),
          "deviceBinding.tokenHash": hashDeviceToken(deviceToken),
          "deviceBinding.boundAt": new Date(),
        },
      },
      { new: true },
    );

    if (!qr) {
      const existingQr = await QR.findOne({ token: qrToken });
      if (!existingQr) return res.status(404).json({ success: false, message: "QR code not found." });
      return res.status(409).json({ success: false, message: "This QR code has already been assigned or disabled." });
    }

    if (mr.credits == null) {
      mr.credits = 120;
      await mr.save();
    }

    const token = createMrToken(mr);

    // Temporary device credential for QR binding.
    const deviceToken = createDeviceToken();

    return res.json({
      success: true,
      message: "MR login successful.",
      token,
      deviceToken,\n      qr: { id: qr._id, token: qr.token, status: qr.status },
      mr: {
        id: mr._id,
        mrId: mr.mrId,
        mrName: mr.mrName,
        email: mr.email,
        hq: mr.hq,
        region: mr.region,
        zone: mr.zone,
        role: mr.role,\n        credits: mr.credits ?? 120,
      },
    });
  } catch (error) {
    next(error);
  }
};

module.exports = {
  loginMr,
};
