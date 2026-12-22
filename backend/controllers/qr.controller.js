const crypto = require("crypto");
const fs = require("fs/promises");
const path = require("path");
const QRCode = require("qrcode");
const QR = require("../models/QR");

const QR_STORAGE_DIR = path.resolve(__dirname, "../storage/qrcodes");
const getFrontendUrl = () => (process.env.FRONTEND_URL || "http://192.168.1.3:5173").replace(/\/$/, "");
const getBackendUrl = () => (process.env.BACKEND_URL || `http://localhost:${process.env.PORT || 5000}`).replace(/\/$/, "");

const createQRCode = async () => {
  let token;
  do { token = crypto.randomBytes(18).toString("hex"); } while (await QR.exists({ token }));
  const code = `IG-${token.slice(0, 8).toUpperCase()}`;
  const qrUrl = `${getFrontendUrl()}/qr/${token}`;
  const imageFileName = `${code}.png`;
  await QRCode.toFile(path.join(QR_STORAGE_DIR, imageFileName), qrUrl, {
    type: "png", width: 800, margin: 2, errorCorrectionLevel: "H",
  });
  const qr = await QR.create({ code, token, qrUrl, imageFileName });
  return {
    id: qr._id, code: qr.code, token: qr.token, status: qr.status,
    qrUrl: qr.qrUrl, imageUrl: `${getBackendUrl()}/qrcodes/${qr.imageFileName}`,
    createdAt: qr.createdAt,
  };
};

const generateQRCodes = async (req, res, next) => {
  try {
    const quantity = Number(req.body.quantity);
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > 1000) {
      return res.status(400).json({ success: false, message: "quantity must be an integer between 1 and 1000." });
    }
    await fs.mkdir(QR_STORAGE_DIR, { recursive: true });
    const qrCodes = [];
    for (let i = 0; i < quantity; i += 1) qrCodes.push(await createQRCode());
    return res.status(201).json({ success: true, count: qrCodes.length, qrCodes });
  } catch (error) { return next(error); }
};

const listQRCodes = async (req, res, next) => {
  try {
    const qrs = await QR.find().sort({ createdAt: -1 })
      .select("code token status assignedByMr qrUrl imageFileName assignedAt createdAt updatedAt")
      .populate("assignedByMr", "mrId mrName");
    const qrCodes = qrs.map(qr => ({
      id: qr._id, code: qr.code, token: qr.token, status: qr.status,
      assignedByMr: qr.assignedByMr, qrUrl: qr.qrUrl,
      imageUrl: `${getBackendUrl()}/qrcodes/${qr.imageFileName}`,
      assignedAt: qr.assignedAt, createdAt: qr.createdAt, updatedAt: qr.updatedAt,
    }));
    return res.json({ success: true, count: qrCodes.length, qrCodes });
  } catch (error) { return next(error); }
};

const getQRByToken = async (req, res, next) => {
  try {
    const qr = await QR.findOne({ token: req.params.token })
      .select("code token status assignedByMr qrUrl imageFileName assignedAt createdAt")
      .populate("assignedByMr", "mrId mrName");
    if (!qr) return res.status(404).json({ success: false, message: "QR code not found." });
    if (qr.status === "disabled") return res.status(403).json({ success: false, message: "This QR code has been disabled." });
    return res.json({ success: true, qr: {
      id: qr._id, code: qr.code, token: qr.token, status: qr.status,
      assignedByMr: qr.assignedByMr, qrUrl: qr.qrUrl,
      imageUrl: `${getBackendUrl()}/qrcodes/${qr.imageFileName}`,
      assignedAt: qr.assignedAt, createdAt: qr.createdAt,
    }});
  } catch (error) { return next(error); }
};

module.exports = { generateQRCodes, listQRCodes, getQRByToken };
