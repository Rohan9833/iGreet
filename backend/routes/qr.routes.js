const express = require("express");

const {
  generateQRCodes,
  listQRCodes,
  getQRByToken,
  approveDevice,
  confirmDeviceApproval,
  requestApproval,
} = require("../controllers/qr.controller");

const router = express.Router();

router.post("/generate", generateQRCodes);
router.post("/request-approval/:token", requestApproval);
router.get("/", listQRCodes);
router.get("/:token", getQRByToken);
router.get("/approve-device/:approvalToken", approveDevice);
router.post("/approve-device/:approvalToken", confirmDeviceApproval);

module.exports = router;