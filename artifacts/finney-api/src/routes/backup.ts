import { Router } from "express";
import { requireAuth, requireAdmin } from "../middlewares/auth";
import path from "path";
import fs from "fs";
import os from "os";
import crypto from "crypto";
import { sqlite } from "@workspace/db";
import { logger } from "../lib/logger";

const router = Router();
router.use(requireAuth, requireAdmin);

router.get("/download", async (_req, res) => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "finney-backup-"));
  try {
    fs.chmodSync(tmpDir, 0o700);
  } catch {
    // Windows does not enforce POSIX chmod; ignore
  }
  const tmpBackupPath = path.join(tmpDir, `finney-backup-${crypto.randomUUID()}.db`);

  const cleanup = () => {
    try {
      if (fs.existsSync(tmpDir)) {
        fs.rmSync(tmpDir, { recursive: true, force: true });
      }
    } catch (cleanupErr) {
      logger.error({ cleanupErr }, "Failed to remove temporary backup directory");
    }
  };

  try {
    await sqlite.backup(tmpBackupPath);
    try {
      fs.chmodSync(tmpBackupPath, 0o600);
    } catch {
      // Ignore on platforms without POSIX permissions
    }

    const downloadFilename = `finney-backup-${new Date().toISOString().split("T")[0]}.db`;
    res.download(tmpBackupPath, downloadFilename, () => {
      cleanup();
    });
  } catch (err: any) {
    logger.error({ err }, "Online SQLite backup failed");
    cleanup();
    res.status(500).json({ error: "Failed to create consistent database backup" });
  }
});

export default router;
