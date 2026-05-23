import { Router } from "express";
import { requireAuth, requireAdmin } from "../middlewares/auth";
import path from "path";
import fs from "fs";

const router = Router();
router.use(requireAuth, requireAdmin);

router.get("/download", (req, res) => {
  const dbPath = process.env.DATABASE_URL || path.resolve(process.cwd(), "../../data/finney.db");
  
  if (!fs.existsSync(dbPath)) {
    res.status(404).json({ error: "Database file not found" });
    return;
  }

  res.download(dbPath, `finney-backup-${new Date().toISOString().split("T")[0]}.db`);
});

export default router;
