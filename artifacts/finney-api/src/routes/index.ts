import { Router, type IRouter } from "express";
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

const router: IRouter = Router();

router.use(healthRouter);
router.use(quotesRouter);
router.use(proxyRouter);
router.use(historyRouter);
router.use(chartRouter);

router.use("/auth", authRouter);
router.use("/admin", adminRouter);
router.use("/finance", financeRouter);
router.use("/backup", backupRouter);
router.use("/db", dbRouter);
router.use("/markets", marketsRouter);

export default router;