import { Router } from "express";

import { AdminCampaignsController } from "../controllers/admin-campaigns.controller";
import { excelUpload } from "../middlewares/upload.middleware";
import { requirePlanFeature } from "../middlewares/plan-entitlement.middleware";

const router = Router();
router.use(requirePlanFeature("campaignsEnabled"));

router.get("/", AdminCampaignsController.index);
router.get("/create", AdminCampaignsController.create);
/** CSV de ejemplo con las columnas que pide la plantilla elegida. */
router.get("/example", AdminCampaignsController.example);
router.post("/", AdminCampaignsController.store);
router.post(
    "/excel",
    excelUpload.single("excel"),
    AdminCampaignsController.storeFromExcel
);
router.get("/:id", AdminCampaignsController.show);
router.post("/:id/send", AdminCampaignsController.send);
router.post("/:id/pause", AdminCampaignsController.pause);
router.post("/:id/resume", AdminCampaignsController.resume);
router.post("/:id/cancel", AdminCampaignsController.cancel);
router.post("/:id/retry-failed", AdminCampaignsController.retryFailed);

export default router;
