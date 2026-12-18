const crypto = require("crypto");
const fs = require("fs/promises");
const path = require("path");
const QRCode = require("qrcode");
const { hashDeviceToken } = require("../middleware/mrAuth");
const QR = require("../models/QR");

const QR_STORAGE_DIR = path.resolve(__dirname, "../storage/qrcodes");

const getFrontendUrl = () => {
  return (
    process.env.FRONTEND_URL || "http://192.168.1.3:5173"
  ).replace(/\/$/, "");
};

const getBackendUrl = () => {
  return (
    process.env.BACKEND_URL ||
    `http://localhost:${process.env.PORT || 5000}`
  ).replace(/\/$/, "");
};

const createUniqueToken = async () => {
  let token;
  let exists = true;

  while (exists) {
    token = crypto.randomBytes(18).toString("hex");
    exists = await QR.exists({ token });
  }

  return token;
};

const createQRCode = async () => {
  const token = await createUniqueToken();
  const shortToken = token.slice(0, 8).toUpperCase();
  const code = `IG-${shortToken}`;
  const qrUrl = `${getFrontendUrl()}/qr/${token}`;
  const imageFileName = `${code}.png`;
  const imagePath = path.join(QR_STORAGE_DIR, imageFileName);

  await QRCode.toFile(imagePath, qrUrl, {
    type: "png",
    width: 800,
    margin: 2,
    errorCorrectionLevel: "H",
  });

  const qr = await QR.create({
    code,
    token,
    qrUrl,
    imageFileName,
  });

  return {
    id: qr._id,
    code: qr.code,
    token: qr.token,
    status: qr.status,
    qrUrl: qr.qrUrl,
    imageUrl: `${getBackendUrl()}/qrcodes/${qr.imageFileName}`,
    createdAt: qr.createdAt,
  };
};

const generateQRCodes = async (req, res, next) => {
  try {
    const requestedQuantity = Number(req.body.quantity);

    if (!Number.isInteger(requestedQuantity) || requestedQuantity < 1) {
      return res.status(400).json({
        success: false,
        message: "quantity must be a positive integer.",
      });
    }

    if (requestedQuantity > 1000) {
      return res.status(400).json({
        success: false,
        message: "You can generate a maximum of 1000 QR codes per request.",
      });
    }

    await fs.mkdir(QR_STORAGE_DIR, { recursive: true });

    const qrCodes = [];

    for (let index = 0; index < requestedQuantity; index += 1) {
      qrCodes.push(await createQRCode());
    }

    return res.status(201).json({
      success: true,
      message: `${qrCodes.length} QR code(s) generated successfully.`,
      count: qrCodes.length,
      qrCodes,
    });
  } catch (error) {
    return next(error);
  }
};

const listQRCodes = async (req, res, next) => {
  try {
    const qrs = await QR.find()
      .sort({ createdAt: -1 })
      .select(
        "code token status doctor assignedByMr qrUrl imageFileName assignedAt createdAt updatedAt",
      )
      .populate("doctor", "doctorName doctorCode speciality clinicName city area email mobile credits status")
      .populate("assignedByMr", "mrId mrName");

    const qrCodes = qrs.map((qr) => ({
      id: qr._id,
      code: qr.code,
      token: qr.token,
      status: qr.status,
      doctor: qr.doctor,
      assignedByMr: qr.assignedByMr,
      qrUrl: qr.qrUrl,
      imageUrl: `${getBackendUrl()}/qrcodes/${qr.imageFileName}`,
      assignedAt: qr.assignedAt,
      createdAt: qr.createdAt,
      updatedAt: qr.updatedAt,
    }));

    return res.json({
      success: true,
      count: qrCodes.length,
      qrCodes,
    });
  } catch (error) {
    return next(error);
  }
};


const getQRByToken = async (req, res, next) => {
  try {
    const qr = await QR.findOne({
      token: req.params.token,
    })
      .select(
        "code token status doctor assignedByMr qrUrl imageFileName assignedAt createdAt deviceBinding.deviceId deviceBinding.boundAt +deviceBinding.tokenHash",
      )
      .populate("assignedByMr", "mrId mrName");

    if (!qr) {
      return res.status(404).json({
        success: false,
        message: "QR code not found.",
      });
    }

    // Disabled QRs must not be used.
    if (qr.status === "disabled") {
      return res.status(403).json({
        success: false,
        message: "This QR code has been disabled.",
      });
    }

    // Unassigned QRs remain available for the registration flow.
    if (qr.status === "assigned") {
      const deviceToken = req.get("X-Device-Token");
      const storedHash = qr.deviceBinding?.tokenHash;

      if (!deviceToken || !storedHash) {
        return res.status(403).json({
          success: false,
          message: "This QR code requires its assigned device.",
        });
      }

      const receivedHash = hashDeviceToken(deviceToken);

      const receivedBuffer = Buffer.from(receivedHash, "hex");
      const storedBuffer = Buffer.from(storedHash, "hex");

      if (
        receivedBuffer.length !== storedBuffer.length ||
        !crypto.timingSafeEqual(receivedBuffer, storedBuffer)
      ) {
        setImmediate(() =>
          storePendingAndNotify(qr, receivedHash).catch((err) =>
            console.error("Device approval notification failed:", err),
          ),
        );

        return res.status(403).json({
          success: false,
          code: "DEVICE_APPROVAL_PENDING",
          message: "This QR code is assigned to another device.",
        });
      }
    }

    return res.json({
      success: true,
      qr: {
        id: qr._id,
        code: qr.code,
        token: qr.token,
        status: qr.status,
        doctor: qr.doctor,
        assignedByMr: qr.assignedByMr,
        qrUrl: qr.qrUrl,
        imageUrl: `${getBackendUrl()}/qrcodes/${qr.imageFileName}`,
        assignedAt: qr.assignedAt,
        createdAt: qr.createdAt,
      },
    });
  } catch (error) {
    return next(error);
  }
};


const { verifyApprovalToken, storePendingAndNotify } = require("../middleware/mrAuth");
const MR = require("../models/MR");

const approveDevice = async (req, res, next) => {
  try {
    const { approvalToken } = req.params;

    if (!approvalToken) {
      return res.status(400).send("Approval token is missing.");
    }

    const qr = await QR.findOne({
      "pendingDeviceRequest.approvalToken": approvalToken,
    }).select(
      "+deviceBinding.tokenHash +pendingDeviceRequest.tokenHash +pendingDeviceRequest.approvalToken",
    );

    if (!qr) {
      return res
        .status(404)
        .send("This approval link is invalid or has already been used.");
    }

    const { requestedAt, tokenHash } = qr.pendingDeviceRequest;

    const isExpired =
      Date.now() - requestedAt.getTime() > 24 * 60 * 60 * 1000; // 24 hours
    if (isExpired) {
      return res
        .status(410)
        .send(
          "This approval link has expired. Please try accessing the QR code from the new device again to get a new link.",
        );
    }

    const mr = await MR.findById(qr.assignedByMr);
    if (!mr) {
      return res
        .status(404)
        .send("The MR associated with this QR code could not be found.");
    }

    if (!verifyApprovalToken(approvalToken, qr._id)) {
      return res.status(403).send("This approval link is invalid or forged.");
    }

    qr.deviceBinding = {
      tokenHash,
      boundAt: new Date(),
    };

    qr.pendingDeviceRequest = undefined;

    await qr.save();

    return res.send(
      "Success! The new device has been approved. You can now use it to access the QR code's features.",
    );
  } catch (error) {
    console.error("Device approval failed:", error);
    return res
      .status(500)
      .send(
        "An unexpected error occurred during device approval. Please try again later.",
      );
  }
};

const requestApproval = async (req, res, next) => {
  try {
    const qr = await QR.findOne({ token: req.params.token }).select(
      "+deviceBinding.tokenHash",
    );

    if (!qr) {
      return res.status(404).json({ success: false, message: "QR code not found." });
    }

    if (qr.status !== "assigned") {
      return res.status(409).json({ success: false, message: "This QR code is not assigned." });
    }

    const deviceToken = req.get("X-Device-Token");
    if (!deviceToken) {
      return res.status(400).json({ success: false, message: "Device token is required." });
    }

    const receivedHash = hashDeviceToken(deviceToken);

    // Force-send by bypassing the cooldown — user explicitly clicked the button.
    await storePendingAndNotify(qr, receivedHash, { force: true });

    return res.json({
      success: true,
      message: "Approval request sent to the MR.",
    });
  } catch (error) {
    console.error("requestApproval failed:", error);
    return next(error);
  }
};

module.exports = {
  generateQRCodes,
  listQRCodes,
  getQRByToken,
  approveDevice,
  requestApproval,
};
