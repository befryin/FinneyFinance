import { Router } from "express";
import { requireAuth, requireAdmin } from "../middlewares/auth";
import path from "path";
import fs from "fs";
import os from "os";
import { sqlite } from "@workspace/db";
import { logger } from "../lib/logger";

const router = Router();
router.use(requireAuth, requireAdmin);

router.get("/download", async (req, res) => {
  const tmpBackupPath = path.resolve(os.tmpdir(), `finney-backup-${Date.now()}.db`);
  try {
    // Take an online point-in-time snapshot directly using SQLite's backup API.
    // This safely checkpoints WAL frames and avoids race conditions or corrupt downloads
    // if other queries are writing to the database concurrently.
    await sqlite.backup(tmpBackupPath);

    const downloadFilename = `finney-backup-${new Date().toISOString().split("T")[0]}.db`;
    res.download(tmpBackupPath, downloadFilename, () => {
      try {
        if (fs.existsSync(tmpBackupPath)) {
          fs.unlinkSync(tmpBackupPath);
        }
      } catch (cleanupErr) {
        logger.error({ cleanupErr }, "Failed to remove temporary backup file");
      }
    });
  } catch (err: any) {
    logger.error({ err }, "Online SQLite backup failed");
    if (fs.existsSync(tmpBackupPath)) {
      try { fs.unlinkSync(tmpBackupPath); } catch {}
    }
    res.status(500).json({ error: "Failed to create consistent database backup" });
  }
});

export default router;

