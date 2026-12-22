const express = require("express");
const multer = require("multer");
const {
  getDoctorByQRToken, getCurrentMr, getMyGenerations, createGeneration, getDoctorGenerationsByQRToken,
  getGenerationFile, downloadGenerationFile,
} = require("../controllers/doctor.controller");
const { requireMrAuth } = require("../middleware/mrAuth");
const router = express.Router();
const generationUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    if (!["image/png", "image/jpeg", "image/webp"].includes(file.mimetype)) {
      return cb(new Error("Generated card must be a PNG, JPEG or WebP image."));
    }
    cb(null, true);
  },
});
router.get("/me", requireMrAuth, getCurrentMr);
router.get("/generations", requireMrAuth, getMyGenerations);
router.get("/by-qr/:token", requireMrAuth, getDoctorByQRToken);
router.post("/generate", requireMrAuth, generationUpload.single("card"), createGeneration);
router.get("/generations/by-qr/:token", requireMrAuth, getDoctorGenerationsByQRToken);
router.get("/generations/file/:generationId", requireMrAuth, getGenerationFile);
router.get("/generations/download/:generationId", requireMrAuth, downloadGenerationFile);
module.exports = router;
