const express = require("express");

const {
  generateQRCodes,
  listQRCodes,
  getQRByToken,
  approveDevice,
  requestApproval,
} = require("../controllers/qr.controller");

const router = express.Router();

router.post("/generate", generateQRCodes);
router.post("/request-approval/:token", requestApproval);
router.get("/", listQRCodes);
router.get("/:token", getQRByToken);
router.get("/approve-device/:approvalToken", approveDevice);

module.exports = router;