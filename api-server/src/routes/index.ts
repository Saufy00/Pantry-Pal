import { Router, type IRouter } from "express";
import healthRouter from "./health";
import itemsRouter from "./items";
import identifyRouter from "./identify";

const router: IRouter = Router();

router.use(healthRouter);
router.use(itemsRouter);
router.use(identifyRouter);

export default router;
