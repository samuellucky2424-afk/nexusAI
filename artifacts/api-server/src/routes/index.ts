import { Router, type IRouter } from "express";
import healthRouter from "./health.js";
import tradingRouter from "./trading.js";

const router: IRouter = Router();

router.use(healthRouter);
router.use(tradingRouter);

export default router;
