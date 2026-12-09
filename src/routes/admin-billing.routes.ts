import { Router } from "express";

import { AdminBillingController } from "../controllers/admin-billing.controller";

const router = Router();
router.post("/trial/checkout", AdminBillingController.createTrialCheckout);
router.post("/portal", AdminBillingController.createPortalSession);

export default router;
