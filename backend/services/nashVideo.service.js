const { spawn } = require("child_process");
const fs = require("fs/promises");
const path = require("path");

const NASH_ROOT = path.join(__dirname, "..", "python", "Nash");
const PYTHON_SCRIPT = path.join(NASH_ROOT, "nash.py");

const REQUIRED_ASSETS = [
  "nash.py",
  "nash.mp4",
  "nashban.png",
  "AnekLatin[wdth,wght].ttf",
  "Poppins-Medium.ttf",
];

/*
 * ============================================================
 * SIMPLE NASH FIFO QUEUE
 * ============================================================
 *
 * Every request is added to this queue.
 *
 * Example:
 *
 * Request 1
 * Request 2
 * Request 3
 *
 * Processing:
 *
 * Request 1 → Python → finish
 * Request 2 → Python → finish
 * Request 3 → Python → finish
 *
 * Only ONE Nash Python process runs at a time.
 */

const nashQueue = [];
let isProcessing = false;

const getPythonCommand = () =>
  process.env.PYTHON_BIN ||
  (process.platform === "win32" ? "python" : "python3");

const ensureNashAssets = async () => {
  const missing = [];

  for (const filename of REQUIRED_ASSETS) {
    try {
      await fs.access(path.join(NASH_ROOT, filename));
    } catch {
      missing.push(filename);
    }
  }

  if (missing.length) {
    const error = new Error(
      `Nash video template is missing required files: ${missing.join(", ")}`
    );

    error.code = "NASH_ASSETS_MISSING";

    throw error;
  }
};

/*
 * ============================================================
 * ACTUAL NASH PROCESS
 * ============================================================
 *
 * This function runs ONE Nash generation.
 *
 * Do not call this directly from your controller.
 * Use runNashVideo() below.
 */

const executeNashVideo = ({
  name,
  qualification,
  specialization,
  hospital,
  inputImagePath,
  outputVideoPath,
}) =>
  new Promise((resolve, reject) => {
    const args = [
      PYTHON_SCRIPT,
      "--name",
      name,
      "--qualification",
      qualification,
      "--specialization",
      specialization,
      "--hospital",
      hospital,
      "--input_image",
      inputImagePath,
      "--output_video",
      outputVideoPath,
    ];

    console.log(
      `[NASH] Starting generation for: ${name}`
    );

    const child = spawn(getPythonCommand(), args, {
      cwd: NASH_ROOT,
      env: process.env,
      shell: false,
      windowsHide: true,
      stdio: ["ignore", "pipe", "pipe"],
    });

    let stdout = "";
    let stderr = "";

    child.stdout.on("data", (chunk) => {
      const text = chunk.toString();

      stdout += text;

      console.log(`[NASH] ${text.trim()}`);
    });

    child.stderr.on("data", (chunk) => {
      const text = chunk.toString();

      stderr += text;

      console.error(`[NASH ERROR] ${text.trim()}`);
    });

    child.on("error", (error) => {
      error.code = error.code || "PYTHON_SPAWN_FAILED";

      reject(error);
    });

    child.on("close", async (code) => {
      if (code !== 0) {
        const error = new Error(
          stderr.trim() ||
            stdout.trim() ||
            `Nash video process exited with code ${code}.`
        );

        error.code = "NASH_PROCESS_FAILED";
        error.exitCode = code;
        error.stdout = stdout;
        error.stderr = stderr;

        return reject(error);
      }

      try {
        const stats = await fs.stat(outputVideoPath);

        if (!stats.isFile() || stats.size === 0) {
          const error = new Error(
            stdout.trim() ||
              "Nash video process finished without creating an output video."
          );

          error.code = "NASH_OUTPUT_MISSING";
          error.stdout = stdout;
          error.stderr = stderr;

          return reject(error);
        }

        console.log(
          `[NASH] Generation completed for: ${name}`
        );

        return resolve({
          stdout,
          stderr,
          size: stats.size,
        });
      } catch {
        const error = new Error(
          stdout.trim() ||
            "Nash video process finished without creating an output video."
        );

        error.code = "NASH_OUTPUT_MISSING";
        error.stdout = stdout;
        error.stderr = stderr;

        reject(error);
      }
    });
  });

/*
 * ============================================================
 * PROCESS QUEUE
 * ============================================================
 */

const processNextNashJob = async () => {
  // Another Nash job is already running
  if (isProcessing) {
    return;
  }

  // Nothing waiting
  if (nashQueue.length === 0) {
    return;
  }

  isProcessing = true;

  const job = nashQueue.shift();

  console.log(
    `[NASH QUEUE] Starting job. Remaining queue: ${nashQueue.length}`
  );

  try {
    const result = await executeNashVideo(job.data);

    job.resolve(result);
  } catch (error) {
    job.reject(error);
  } finally {
    isProcessing = false;

    console.log(
      `[NASH QUEUE] Job finished. Remaining queue: ${nashQueue.length}`
    );

    // Immediately process the next request
    processNextNashJob();
  }
};

/*
 * ============================================================
 * PUBLIC FUNCTION
 * ============================================================
 *
 * Every caller uses this function.
 *
 * If Nash is busy:
 *
 * Request 1 → runs
 * Request 2 → waits
 * Request 3 → waits
 *
 * When Request 1 finishes:
 *
 * Request 2 → runs
 *
 * When Request 2 finishes:
 *
 * Request 3 → runs
 */

const runNashVideo = (data) =>
  new Promise((resolve, reject) => {
    nashQueue.push({
      data,
      resolve,
      reject,
    });

    console.log(
      `[NASH QUEUE] Request added. Queue size: ${nashQueue.length}`
    );

    processNextNashJob();
  });

/*
 * ============================================================
 * QUEUE STATUS
 * ============================================================
 *
 * Optional helper if you want to see how many requests
 * are waiting.
 */

const getNashQueueStatus = () => ({
  processing: isProcessing,
  waiting: nashQueue.length,
  total: nashQueue.length + (isProcessing ? 1 : 0),
});

module.exports = {
  NASH_ROOT,
  PYTHON_SCRIPT,
  REQUIRED_ASSETS,
  ensureNashAssets,
  runNashVideo,
  getNashQueueStatus,
};