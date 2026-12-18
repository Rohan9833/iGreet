const crypto = require("crypto");
const nodemailer = require("nodemailer");
const MR = require("../models/MR");
const QR = require("../models/QR");

const APPROVAL_TTL_MS = 24 * 60 * 60 * 1000;
const APPROVAL_COOLDOWN_MS = 5 * 60 * 1000;

const getMailTransport = () =>
  nodemailer.createTransport({
    host: process.env.EMAIL_HOST,
    port: Number(process.env.EMAIL_PORT) || 587,
    secure: process.env.EMAIL_SECURE === "true",
    auth: {
      user: process.env.EMAIL_USER,
      pass: process.env.EMAIL_PASS,
    },
  });

const createApprovalToken = (qrId) => {
  const nonce = crypto.randomBytes(24).toString("hex");
  const payload = `${String(qrId)}.${nonce}`;
  const sig = crypto
    .createHmac("sha256", getSecret())
    .update(payload)
    .digest("hex");
  return `${payload}.${sig}`;
};

const verifyApprovalToken = (token, qrId) => {
  const parts = String(token || "").split(".");
  if (parts.length !== 3) return false;
  const [id, nonce, sig] = parts;
  if (id !== String(qrId)) return false;
  const payload = `${id}.${nonce}`;
  const expected = crypto
    .createHmac("sha256", getSecret())
    .update(payload)
    .digest("hex");
  const sigBuf = Buffer.from(sig, "hex");
  const expBuf = Buffer.from(expected, "hex");
  return sigBuf.length === expBuf.length && crypto.timingSafeEqual(sigBuf, expBuf);
};

const TOKEN_TTL_MS = 8 * 60 * 60 * 1000;
const DEFAULT_DEV_SECRET = "igreet-mr-dev-secret-change-me";

const getSecret = () => {
  // Use the configured secret when available. The fallback keeps local
  // development working when .env has not been updated yet.
  return process.env.MR_AUTH_SECRET || DEFAULT_DEV_SECRET;
};

const createMrToken = (mr) => {
  const issuedAt = Date.now();
  const expiresAt = issuedAt + TOKEN_TTL_MS;

  const payload = Buffer.from(
    JSON.stringify({
      mrId: String(mr._id),
      role: "mr",
      issuedAt,
      expiresAt,
    }),
  ).toString("base64url");

  const signature = crypto
    .createHmac("sha256", getSecret())
    .update(payload)
    .digest("base64url");

  return `${payload}.${signature}`;
};

const verifyMrToken = (token) => {
  const [payload, signature] = String(token || "").split(".");

  if (!payload || !signature) {
    return null;
  }

  const expectedSignature = crypto
    .createHmac("sha256", getSecret())
    .update(payload)
    .digest("base64url");

  const signatureBuffer = Buffer.from(signature);
  const expectedBuffer = Buffer.from(expectedSignature);

  if (
    signatureBuffer.length !== expectedBuffer.length ||
    !crypto.timingSafeEqual(signatureBuffer, expectedBuffer)
  ) {
    return null;
  }

  try {
    const decoded = JSON.parse(
      Buffer.from(payload, "base64url").toString("utf8"),
    );

    if (
      decoded.role !== "mr" ||
      !decoded.mrId ||
      !decoded.expiresAt ||
      decoded.expiresAt <= Date.now()
    ) {
      return null;
    }

    return decoded;
  } catch {
    return null;
  }
};

const createDeviceToken = () => {
  return crypto.randomBytes(32).toString("hex");
};

const hashDeviceToken = (token) => {
  return crypto.createHash("sha256").update(token).digest("hex");
};

// Verify the X-Device-Token header against the hash stored on a QR document.
// Returns true on success.
// On wrong device: stores a pending approval request, emails the MR, responds
// with 403 + code DEVICE_APPROVAL_PENDING, and returns false.
// The caller must return immediately when this returns false.
const verifyQRDevice = async (req, res, qr) => {
  const deviceToken = req.get("X-Device-Token");
  const storedHash = qr?.deviceBinding?.tokenHash;

  if (
    !deviceToken ||
    typeof deviceToken !== "string" ||
    deviceToken.length < 32 ||
    deviceToken.length > 256 ||
    !storedHash ||
    !/^[a-f0-9]{64}$/i.test(storedHash)
  ) {
    res.status(403).json({
      success: false,
      code: "DEVICE_APPROVAL_PENDING",
      message: "Access is pending approval from the registered device. Please Check Your Email for Approval Link.",
    });
    return false;
  }

  const receivedHash = hashDeviceToken(deviceToken);
  const receivedBuffer = Buffer.from(receivedHash, "hex");
  const storedBuffer = Buffer.from(storedHash, "hex");

  if (
    receivedBuffer.length !== storedBuffer.length ||
    !crypto.timingSafeEqual(receivedBuffer, storedBuffer)
  ) {
    // Wrong device — store pending request and email the MR.
    // Fire-and-forget: never block the response on mail success.
    setImmediate(() =>
      storePendingAndNotify(qr, receivedHash).catch((err) =>
        console.error("Device approval notification failed:", err),
      ),
    );

    res.status(403).json({
      success: false,
      code: "DEVICE_APPROVAL_PENDING",
      message: "Access is pending approval from the registered device. Please Check Your Email for Approval Link.",
    });
    return false;
  }

  return true;
};

const storePendingAndNotify = async (qr, newTokenHash, { force = false } = {}) => {
  // Reload with hidden fields so we can check the existing pending request.
  const fresh = await QR.findById(qr._id).select(
    "+pendingDeviceRequest.tokenHash +pendingDeviceRequest.approvalToken",
  ).populate("assignedByMr", "mrName email");

  if (!fresh) return;

  const existing = fresh.pendingDeviceRequest;
  const now = Date.now();

  // Suppress duplicate emails within the cooldown window unless forced.
  if (
    !force &&
    existing?.requestedAt &&
    now - new Date(existing.requestedAt).getTime() < APPROVAL_COOLDOWN_MS
  ) {
    return;
  }

  const approvalToken = createApprovalToken(fresh._id);

  await QR.updateOne(
    { _id: fresh._id },
    {
      $set: {
        "pendingDeviceRequest.tokenHash": newTokenHash,
        "pendingDeviceRequest.approvalToken": approvalToken,
        "pendingDeviceRequest.requestedAt": new Date(),
      },
    },
  );

  const mr = fresh.assignedByMr;
  if (!mr?.email) {
    throw new Error("The MR assigned to this QR code has no email address configured.");
  }

  const approvalUrl = `${
    (process.env.BACKEND_URL || "http://localhost:5000").replace(/\/$/, "")
  }/api/qr/approve-device/${encodeURIComponent(approvalToken)}?qr=${encodeURIComponent(String(fresh._id))}`;

  const transport = getMailTransport();

  await transport.sendMail({
    from: `"iGreet" <${process.env.EMAIL_USER}>`,
    to: mr.email,
    subject: `Device access request for QR ${fresh.code}`,
    html: `
      <p>Hi ${mr.mrName},</p>
      <p>A new browser or device is requesting access to the doctor dashboard linked to QR code <strong>${fresh.code}</strong>.</p>
      <p>If you authorise this device, click the button below. The previous device will lose access.</p>
      <p style="margin:24px 0">
        <a href="${approvalUrl}" style="background:#f97316;color:#fff;padding:12px 24px;border-radius:8px;text-decoration:none;font-weight:600">Approve New Device</a>
      </p>
      <p>This link expires in 24 hours. If you did not make this request, ignore this email.</p>
      <p style="color:#9aa8b8;font-size:12px">iGreet &mdash; Secure QR Platform</p>
    `,
  });
};

const requireMrAuth = async (req, res, next) => {
  try {
    const authorization = req.headers.authorization || "";
    const [scheme, token] = authorization.split(" ");

    if (scheme !== "Bearer" || !token) {
      return res.status(401).json({
        success: false,
        message: "MR login is required before assigning a QR code.",
      });
    }

    const payload = verifyMrToken(token);

    if (!payload) {
      return res.status(401).json({
        success: false,
        message: "Your MR login session has expired. Please login again.",
      });
    }

    const mr = await MR.findOne({
      _id: payload.mrId,
      role: "mr",
    });

    if (!mr) {
      return res.status(401).json({
        success: false,
        message: "MR account not found.",
      });
    }

    req.mr = mr;
    next();
  } catch (error) {
    next(error);
  }
};

module.exports = {
  createDeviceToken,
  hashDeviceToken,
  verifyQRDevice,
  verifyApprovalToken,
  createMrToken,
  requireMrAuth,
  storePendingAndNotify,
};
