const QR = require("../models/QR");
const { chargeQrGenerationOwner, refundQrGenerationOwner } = require("../utils/qrGenerationOwner");
const Generation = require("../models/Generation");
const fs = require("fs/promises");
const path = require("path");

const GENERATION_CREDIT_COST = Number(process.env.GENERATION_CREDIT_COST || 20);
const GENERATIONS_STORAGE_ROOT = path.join(__dirname, "..", "storage", "generations");

const getOwnedQr = async (req, res) => {
  if (!req.mr) {
    res.status(401).json({ success: false, message: "MR login is required." });
    return null;
  }
  const qrToken = req.body?.qrToken || req.params?.token || req.query?.qrToken;
  if (!qrToken) return null;
  const qr = await QR.findOne({ token: qrToken });
  if (!qr) {
    res.status(404).json({ success: false, message: "QR code not found." });
    return null;
  }
  if (qr.status !== "assigned" || String(qr.assignedByMr) !== String(req.mr._id)) {
    res.status(403).json({ success: false, message: "This QR code is not assigned to your MR account." });
    return null;
  }
  return qr;
};

const getDoctorByQRToken = async (req, res, next) => {
  try {
    const qr = await getOwnedQr(req, res);
    if (!qr) return;
    return res.json({ success: true, qr: {
      id: qr._id, code: qr.code, token: qr.token, status: qr.status,
      assignedAt: qr.assignedAt, assignedByMr: req.mr,
    }, mr: req.mr, doctor: { doctorName: req.mr.mrName, credits: req.mr.credits, status: "active" } });
  } catch (error) { return next(error); }
};

const createGeneration = async (req, res, next) => {
  let storedFilePath = null;
  let chargedOwner = null;
  try {
    const { qrToken, template, receiverName, senderName = "" } = req.body;
    if (!template || !receiverName || !req.file) {
      return res.status(400).json({ success: false, message: "template, receiverName and generated card file are required." });
    }
    const qr = qrToken ? await getOwnedQr(req, res) : null;
    if (qrToken && !qr) return;
    chargedOwner = await chargeQrGenerationOwner(qr, GENERATION_CREDIT_COST, req.mr._id);
    const ownerId = chargedOwner.ownerId;
    const directory = path.join(GENERATIONS_STORAGE_ROOT, String(ownerId));
    await fs.mkdir(directory, { recursive: true });
    const filename = `${Date.now()}-${Math.random().toString(36).slice(2, 10)}.png`;
    storedFilePath = path.join(directory, filename);
    await fs.writeFile(storedFilePath, req.file.buffer);
    const generation = await Generation.create({
      mr: ownerId, ...(qr ? { qr: qr._id } : {}), type: "greeting-card", template,
      creditsUsed: GENERATION_CREDIT_COST, status: "completed",
      outputUrl: `/generations/${ownerId}/${filename}`,
      metadata: { receiverName, senderName, mimeType: req.file.mimetype, fileSize: req.file.size },
    });
    return res.status(201).json({ success: true, message: "Generation created and stored successfully.", generation: {
      id: generation._id, template: generation.template, creditsUsed: generation.creditsUsed,
      status: generation.status, outputUrl: generation.outputUrl, createdAt: generation.createdAt,
    }, credits: chargedOwner.credits });
  } catch (error) {
    if (storedFilePath) await fs.rm(storedFilePath, { force: true }).catch(() => {});
    if (chargedOwner) await refundQrGenerationOwner(chargedOwner, GENERATION_CREDIT_COST).catch(() => {});
    return next(error);
  }
};

const resolveGenerationFile = async (generationId, mrId) => {
  const generation = await Generation.findOne({ _id: generationId, mr: mrId }).select("mr outputUrl template type metadata qr");
  if (!generation) return null;
  const relative = String(generation.outputUrl || "").replace(/^\/+/, "");
  if (!relative.startsWith("generations/")) return null;
  const filePath = path.resolve(GENERATIONS_STORAGE_ROOT, relative.slice("generations/".length));
  if (!filePath.startsWith(path.resolve(GENERATIONS_STORAGE_ROOT) + path.sep)) return null;
  await fs.access(filePath);
  return { generation, filePath };
};

const getGenerationFile = async (req, res, next) => {
  try {
    if (!req.mr) return res.status(401).json({ success: false, message: "MR login is required." });
    const found = await resolveGenerationFile(req.params.generationId, req.mr._id).catch(() => null);
    if (!found) return res.status(404).json({ success: false, message: "Generated file not found." });
    res.setHeader("Content-Type", found.generation.metadata?.mimeType || "image/png");
    res.setHeader("Cache-Control", "private, no-store");
    return res.sendFile(found.filePath);
  } catch (error) { return next(error); }
};

const downloadGenerationFile = async (req, res, next) => {
  try {
    if (!req.mr) return res.status(401).json({ success: false, message: "MR login is required." });
    const found = await resolveGenerationFile(req.params.generationId, req.mr._id).catch(() => null);
    if (!found) return res.status(404).json({ success: false, message: "Generated file not found." });
    const ext = path.extname(found.filePath) || (found.generation.type === "greeting-video" ? ".mp4" : ".png");
    const safe = String(found.generation.template || "generation").replace(/[^a-z0-9_-]+/gi, "-");
    res.setHeader("Cache-Control", "private, no-store");
    return res.download(found.filePath, `${safe}-${found.generation._id}${ext}`);
  } catch (error) { return next(error); }
};

const getDoctorGenerationsByQRToken = async (req, res, next) => {
  try {
    const qr = await getOwnedQr(req, res);
    if (!qr) return;
    const generations = await Generation.find({ mr: req.mr._id })
      .sort({ createdAt: -1 }).limit(200)
      .select("type template creditsUsed status outputUrl metadata createdAt updatedAt").lean();
    return res.json({ success: true, count: generations.length, generations });
  } catch (error) { return next(error); }
};

const getCurrentMr = async (req, res) => res.json({ success: true, mr: { _id: req.mr._id, mrId: req.mr.mrId, mrName: req.mr.mrName, email: req.mr.email, hq: req.mr.hq, region: req.mr.region, zone: req.mr.zone, role: req.mr.role, credits: req.mr.credits ?? 0 }, doctor: { doctorName: req.mr.mrName, credits: req.mr.credits ?? 0, status: "active" } });

const getMyGenerations = async (req, res, next) => {
  try {
    if (!req.mr) return res.status(401).json({ success: false, message: "MR login is required." });
    const generations = await Generation.find({ mr: req.mr._id }).sort({ createdAt: -1 }).limit(200).select("type template creditsUsed status outputUrl metadata createdAt updatedAt").lean();
    return res.json({ success: true, count: generations.length, generations });
  } catch (error) { return next(error); }
};

module.exports = { getDoctorByQRToken, getCurrentMr, getMyGenerations, createGeneration, getDoctorGenerationsByQRToken, getGenerationFile, downloadGenerationFile };
