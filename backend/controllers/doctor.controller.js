const QR = require("../models/QR");
const MR = require("../models/MR");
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
  const qr = await QR.findOne({ token: req.body.qrToken || req.params.token || req.query.qrToken });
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
  let charged = false;
  try {
    const { qrToken, template, receiverName, senderName = "" } = req.body;
    if (!qrToken || !template || !receiverName || !req.file) {
      return res.status(400).json({ success: false, message: "qrToken, template, receiverName and generated card file are required." });
    }
    const qr = await getOwnedQr(req, res);
    if (!qr) return;
    const mr = await MR.findOneAndUpdate(
      { _id: req.mr._id, credits: { $gte: GENERATION_CREDIT_COST } },
      { $inc: { credits: -GENERATION_CREDIT_COST } },
      { new: true },
    );
    if (!mr) {
      const current = await MR.findById(req.mr._id).select("credits");
      return res.status(402).json({ success: false, message: "You do not have enough credits.", credits: current?.credits ?? 0, requiredCredits: GENERATION_CREDIT_COST });
    }
    charged = true;
    const directory = path.join(GENERATIONS_STORAGE_ROOT, String(mr._id));
    await fs.mkdir(directory, { recursive: true });
    const filename = `${Date.now()}-${Math.random().toString(36).slice(2, 10)}.png`;
    storedFilePath = path.join(directory, filename);
    await fs.writeFile(storedFilePath, req.file.buffer);
    const generation = await Generation.create({
      mr: mr._id, qr: qr._id, type: "greeting-card", template,
      creditsUsed: GENERATION_CREDIT_COST, status: "completed",
      outputUrl: `/generations/${mr._id}/${filename}`,
      metadata: { receiverName, senderName, mimeType: req.file.mimetype, fileSize: req.file.size },
    });
    return res.status(201).json({ success: true, message: "Generation created and stored successfully.", generation: {
      id: generation._id, template: generation.template, creditsUsed: generation.creditsUsed,
      status: generation.status, outputUrl: generation.outputUrl, createdAt: generation.createdAt,
    }, credits: mr.credits });
  } catch (error) {
    if (storedFilePath) await fs.rm(storedFilePath, { force: true }).catch(() => {});
    if (charged && req.mr?._id) await MR.updateOne({ _id: req.mr._id }, { $inc: { credits: GENERATION_CREDIT_COST } }).catch(() => {});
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
    const generations = await Generation.find({ mr: req.mr._id, qr: qr._id })
      .sort({ createdAt: -1 }).limit(200)
      .select("type template creditsUsed status outputUrl metadata createdAt updatedAt").lean();
    return res.json({ success: true, count: generations.length, generations });
  } catch (error) { return next(error); }
};

module.exports = { getDoctorByQRToken, createGeneration, getDoctorGenerationsByQRToken, getGenerationFile, downloadGenerationFile };
