import express, { Router, type IRouter } from "express";
import healthRouter from "./health";
import quotesRouter from "./quotes";
import historyRouter from "./history";
import chartRouter from "./chart";
import proxyRouter from "./proxy";
import authRouter from "./auth";
import adminRouter from "./admin";
import financeRouter from "./finance";
import backupRouter from "./backup";
import dbRouter from "./db";
import marketsRouter from "./markets";
import { requireAuth } from "../middlewares/auth";

const router: IRouter = Router();

// Public routes
router.use(healthRouter);
router.use("/auth", authRouter);

// Require authentication for all endpoints below
router.use(requireAuth);

// Mount 50MB JSON body parsers ONLY for authenticated bulk/import routes
const bulkJsonParser = express.json({ limit: "50mb" });
router.use("/db", bulkJsonParser, dbRouter);
router.use("/finance", bulkJsonParser, financeRouter);

router.use(quotesRouter);
router.use(proxyRouter);
router.use(historyRouter);
router.use(chartRouter);
router.use("/admin", adminRouter);
router.use("/backup", backupRouter);
router.use("/markets", marketsRouter);

export default router;
