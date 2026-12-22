const MR = require("../models/MR");
const QR = require("../models/QR");
const {
  createMrToken,
} = require("../middleware/mrAuth");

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

    if (!qrToken) {
      return res.status(400).json({
        success: false,
        message: "QR token is required.",
      });
    }

    const mr = await MR.findOne({ mrId, role: "mr" });

    if (!mr || mr.mrPassword !== mrPassword) {
      return res.status(401).json({
        success: false,
        message: "Invalid MR ID or password.",
      });
    }

    const qr = await QR.findOneAndUpdate(
      { token: qrToken, status: "unassigned", assignedByMr: null },
      { $set: { status: "assigned", assignedByMr: mr._id, assignedAt: new Date() } },
      { new: true },
    );

    let assignedQr = qr;
    if (!assignedQr) {
      assignedQr = await QR.findOne({ token: qrToken });
      if (!assignedQr) {
        return res.status(404).json({ success: false, message: "QR code not found." });
      }
      if (assignedQr.status === "disabled") {
        return res.status(403).json({ success: false, message: "This QR code has been disabled." });
      }
      if (String(assignedQr.assignedByMr || "") !== String(mr._id)) {
        return res.status(409).json({ success: false, message: "This QR code is already assigned to another MR." });
      }
    }

    if (mr.credits == null) {
      mr.credits = 120;
      await mr.save();
    }

    const token = createMrToken(mr);

    return res.json({
      success: true,
      message: "MR login successful.",
      token,
      qr: {
        id: assignedQr._id,
        token: assignedQr.token,
        status: assignedQr.status,
      },
      mr: {
        id: mr._id,
        mrId: mr.mrId,
        mrName: mr.mrName,
        email: mr.email,
        hq: mr.hq,
        region: mr.region,
        zone: mr.zone,
        role: mr.role,
        credits: mr.credits ?? 120,
      },
    });
  } catch (error) {
    next(error);
  }
};

module.exports = {
  loginMr,
};
