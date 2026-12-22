const express = require("express");
const cors = require("cors");
const helmet = require("helmet");
const path = require("path");
const multer = require("multer");

const qrRoutes = require("./routes/qr.routes");
const doctorRoutes = require("./routes/doctor.routes");
const hierarchyRoutes = require("./routes/hierarchy.routes");
const mrAuthRoutes = require("./routes/mrAuth.routes");
const adminRoutes = require("./routes/admin.routes");
const adminAuthRoutes = require("./routes/adminAuth.routes");
const doctorVideoRoutes = require("./routes/doctorVideo.routes");

const app = express();

const allowedOrigins = [
  "http://localhost:5173",
  "http://127.0.0.1:5173",
  "http://192.168.1.6:5173",
  "https://medigreetings.digilateral.com",
];

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 10 * 1024 * 1024,
  },
  fileFilter: (req, file, cb) => {
    const allowedExtensions = [".xlsx", ".xls", ".csv"];
    const extension = file.originalname
      .toLowerCase()
      .slice(file.originalname.lastIndexOf("."));

    if (!allowedExtensions.includes(extension)) {
      return cb(new Error("Only .xlsx, .xls and .csv files are allowed."));
    }

    cb(null, true);
  },
});

app.use(
  helmet({
    crossOriginResourcePolicy: {
      policy: "cross-origin",
    },
  }),
);

const corsOptions = {
  origin: (origin, callback) => {
    if (!origin || allowedOrigins.includes(origin)) {
      return callback(null, true);
    }

    return callback(new Error("CORS blocked for origin: " + origin));
  },
  credentials: true,
};

// The email approval link is a direct browser navigation (GET), not a
// cross-origin JavaScript request. Skip CORS only for this exact endpoint.
app.use((req, res, next) => {
  const isDeviceApprovalNavigation =
    req.method === "GET" &&
    /^\/api\/qr\/approve-device\/[^/]+$/.test(req.path);

  if (isDeviceApprovalNavigation) {
    return next();
  }

  return cors(corsOptions)(req, res, next);
});

app.use(express.json());
app.use(express.urlencoded({ extended: true }));

app.get("/qrcodes/download/:filename", (req, res) => {
  const filename = path.basename(req.params.filename);

  const filePath = path.join(
    __dirname,
    "storage",
    "qrcodes",
    filename,
  );

  res.download(filePath, filename, (error) => {
    if (!error) return;

    if (!res.headersSent) {
      console.error("QR download failed:", error);

      return res.status(404).json({
        success: false,
        message: "QR code file not found.",
      });
    }
  });
});

app.use(
  "/qrcodes",
  express.static(path.join(__dirname, "storage", "qrcodes")),
);

app.use("/api/qr", qrRoutes);
app.use("/api/doctors", doctorRoutes);
app.use("/api/doctor-videos", doctorVideoRoutes);
app.use("/api/hierarchy", upload.single("file"), hierarchyRoutes);
app.use("/api/mr-auth", mrAuthRoutes);
app.use("/api/admin-auth", adminAuthRoutes);
app.use("/api/admin", adminRoutes);



app.get("/", (req, res) => {
  res.json({
    success: true,
    message: "iGreet backend is running",
  });
});
module.exports = app;
