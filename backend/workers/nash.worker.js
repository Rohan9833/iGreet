require("dotenv").config();

const fs = require("fs/promises");
const path = require("path");
const { Worker } = require("bullmq");

const {
  connection,
} = require("../services/nashQueue");

const Generation = require("../models/Generation");
const Doctor = require("../models/Doctor");

const {
  runNashVideo,
  ensureNashAssets,
} = require("../services/nashVideo.service");

const VIDEO_STORAGE_ROOT = path.join(
  __dirname,
  "..",
  "storage",
  "generations",
);

const NASH_WORKER_CONCURRENCY = Math.max(
  1,
  Number(
    process.env.NASH_WORKER_CONCURRENCY || 1,
  ),
);

const NASH_VIDEO_CREDIT_COST = Number(
  process.env.NASH_VIDEO_CREDIT_COST || 20,
);

/* =========================================================
   WORKER
========================================================= */

const worker = new Worker(
  "nash-video",

  async (job) => {
    const {
      generationId,
      doctorId,
      inputImagePath,
      outputFilename,
      name,
      qualification,
      specialization,
      hospital,
    } = job.data;

    console.log(
      `[NASH] Starting job ${job.id}`,
    );

    console.log(
      `[NASH] Generation: ${generationId}`,
    );

    /* -----------------------------------------------------
       VERIFY ASSETS
    ----------------------------------------------------- */

    await ensureNashAssets();

    /* -----------------------------------------------------
       OUTPUT DIRECTORY
    ----------------------------------------------------- */

    const outputDirectory =
      path.join(
        VIDEO_STORAGE_ROOT,
        String(doctorId),
      );

    await fs.mkdir(
      outputDirectory,
      {
        recursive: true,
      },
    );

    const outputVideoPath =
      path.join(
        outputDirectory,
        outputFilename,
      );

    /* -----------------------------------------------------
       MARK PROCESSING
    ----------------------------------------------------- */

    await Generation.findByIdAndUpdate(
      generationId,
      {
        status: "processing",

        "metadata.processingStartedAt":
          new Date(),
      },
    );

    try {
      /* ---------------------------------------------------
         GENERATE VIDEO
      --------------------------------------------------- */

      console.log(
        `[NASH] Running Python for job ${job.id}`,
      );

      const result =
        await runNashVideo({
          name,
          qualification,
          specialization,
          hospital,
          inputImagePath,
          outputVideoPath,
        });

      /* ---------------------------------------------------
         VERIFY OUTPUT
      --------------------------------------------------- */

      const stats =
        await fs.stat(
          outputVideoPath,
        );

      if (
        !stats.isFile() ||
        stats.size === 0
      ) {
        throw new Error(
          "Nash worker generated an empty output video.",
        );
      }

      /* ---------------------------------------------------
         OUTPUT URL
      --------------------------------------------------- */

      const outputUrl =
        `/generations/${doctorId}/${outputFilename}`;

      /* ---------------------------------------------------
         MARK COMPLETED
      --------------------------------------------------- */

      await Generation.findByIdAndUpdate(
        generationId,
        {
          status: "completed",

          outputUrl,

          "metadata.mimeType":
            "video/mp4",

          "metadata.fileSize":
            stats.size,

          "metadata.source":
            "python",

          "metadata.completedAt":
            new Date(),
        },
      );

      /* ---------------------------------------------------
         REMOVE INPUT IMAGE
      --------------------------------------------------- */

      await fs.rm(
        inputImagePath,
        {
          force: true,
        },
      );

      console.log(
        `[NASH] Job completed: ${job.id}`,
      );

      return {
        success: true,

        generationId,

        outputUrl,

        size: stats.size,
      };
    } catch (error) {
      /* ---------------------------------------------------
         REMOVE BROKEN OUTPUT
      --------------------------------------------------- */

      await fs.rm(
        outputVideoPath,
        {
          force: true,
        },
      ).catch(() => {});

      console.error(
        `[NASH] Job ${job.id} failed:`,
        error,
      );

      /*
       * Throw the error.
       *
       * BullMQ will retry the job according
       * to the configured attempts/backoff.
       */
      throw error;
    }
  },

  {
    connection,

    concurrency:
      NASH_WORKER_CONCURRENCY,

    /*
     * Video generation can take several minutes.
     * This prevents BullMQ from considering a
     * legitimate long-running job stalled too quickly.
     */
    lockDuration:
      15 * 60 * 1000,

    stalledInterval:
      30 * 1000,
  },
);

/* =========================================================
   COMPLETED
========================================================= */

worker.on(
  "completed",
  (job) => {
    console.log(
      `[NASH] Job completed: ${job.id}`,
    );
  },
);

/* =========================================================
   FAILED
========================================================= */

worker.on(
  "failed",
  async (job, error) => {
    if (!job) {
      return;
    }

    console.error(
      `[NASH] Job failed: ${job.id}`,
      error?.message,
    );

    const attempts =
      Number(
        job.opts.attempts || 1,
      );

    /*
     * BullMQ emits "failed" for every failed attempt.
     *
     * Only refund when the FINAL attempt has
     * failed.
     */
    if (
      job.attemptsMade < attempts
    ) {
      console.log(
        `[NASH] Job ${job.id} will be retried.`,
      );

      return;
    }

    const {
      generationId,
      doctorId,
      inputImagePath,
    } = job.data;

    /* -----------------------------------------------------
       MARK GENERATION FAILED
    ----------------------------------------------------- */

    await Generation.findByIdAndUpdate(
      generationId,
      {
        status: "failed",

        "metadata.failedAt":
          new Date(),

        "metadata.error":
          (
            error?.message ||
            "Nash video generation failed."
          ).slice(0, 2000),
      },
    );

    /* -----------------------------------------------------
       REFUND CREDIT
    ----------------------------------------------------- */

    /*
     * Refund only after the FINAL attempt.
     *
     * The generation was already charged by
     * the API before entering the queue.
     */
    await Doctor.updateOne(
      {
        _id: doctorId,
      },

      {
        $inc: {
          credits:
            NASH_VIDEO_CREDIT_COST,
        },
      },
    );

    console.log(
      `[NASH] Refunded ${NASH_VIDEO_CREDIT_COST} credits to doctor ${doctorId}`,
    );

    /* -----------------------------------------------------
       REMOVE INPUT
    ----------------------------------------------------- */

    await fs.rm(
      inputImagePath,
      {
        force: true,
      },
    ).catch(() => {});

    console.log(
      `[NASH] Final failure handled for job ${job.id}`,
    );
  },
);

/* =========================================================
   WORKER ERROR
========================================================= */

worker.on(
  "error",
  (error) => {
    console.error(
      "[NASH] Worker error:",
      error,
    );
  },
);

/* =========================================================
   STALLED
========================================================= */

worker.on(
  "stalled",
  (jobId) => {
    console.warn(
      `[NASH] Job stalled: ${jobId}`,
    );
  },
);

/* =========================================================
   GRACEFUL SHUTDOWN
========================================================= */

const shutdown = async (
  signal,
) => {
  console.log(
    `[NASH] Received ${signal}. Shutting down...`,
  );

  try {
    await worker.close();

    await connection.quit();

    console.log(
      "[NASH] Worker shutdown complete.",
    );

    process.exit(0);
  } catch (error) {
    console.error(
      "[NASH] Shutdown error:",
      error,
    );

    process.exit(1);
  }
};

process.on(
  "SIGTERM",
  () => shutdown("SIGTERM"),
);

process.on(
  "SIGINT",
  () => shutdown("SIGINT"),
);

/* =========================================================
   START
========================================================= */

console.log(
  `[NASH] Worker started. Concurrency=${NASH_WORKER_CONCURRENCY}`,
);