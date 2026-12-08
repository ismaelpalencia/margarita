import { Router } from "express";

import { AdminWhatsAppController } from "../controllers/admin-whatsapp.controller";
import { WhatsAppCloudOperationsController } from "../controllers/whatsapp-cloud-operations.controller";

const router = Router();

router.get("/", AdminWhatsAppController.show);
router.post("/account", AdminWhatsAppController.createAccount);
router.post("/accounts/:accountId/toggle", AdminWhatsAppController.toggleAccount);
router.post("/accounts/:accountId/sync-numbers", AdminWhatsAppController.syncNumbers);
router.post("/credentials", AdminWhatsAppController.updateCredentials);
router.post("/encrypt-secrets", AdminWhatsAppController.encryptSecrets);
router.post("/numbers", AdminWhatsAppController.createNumber);
router.post("/numbers/:numberId", AdminWhatsAppController.updateNumber);
router.post("/numbers/:numberId/toggle", AdminWhatsAppController.toggleNumber);
router.post("/numbers/:numberId/ai", AdminWhatsAppController.toggleNumberAi);
router.post("/numbers/:numberId/flows", AdminWhatsAppController.toggleNumberFlows);
router.post("/numbers/:numberId/guided-flows", AdminWhatsAppController.toggleNumberGuidedFlows);
router.post("/numbers/:numberId/test", AdminWhatsAppController.testConnection);
router.get("/account-health", WhatsAppCloudOperationsController.accountHealth);
router.get("/analytics", WhatsAppCloudOperationsController.accountAnalytics);
router.get("/flows/published", WhatsAppCloudOperationsController.publishedFlows);
router.get("/flows", WhatsAppCloudOperationsController.flows);
router.post("/flows/assist", WhatsAppCloudOperationsController.assistFlow);
router.post("/flows/assist-json", WhatsAppCloudOperationsController.assistFlowJson);
router.post("/flows", WhatsAppCloudOperationsController.flows);
router.get("/flows/:flowId/editor", WhatsAppCloudOperationsController.editFlow);
router.post("/flows/:flowId/edit", WhatsAppCloudOperationsController.updateFlow);
router.post("/flows/:flowId/publish", WhatsAppCloudOperationsController.publishFlow);
router.post("/flows/:flowId/clone", WhatsAppCloudOperationsController.cloneFlow);
router.delete("/flows/:flowId", WhatsAppCloudOperationsController.deleteDraftFlow);
router.delete("/flows/:flowId/deprecate", WhatsAppCloudOperationsController.deprecateFlow);
router.get("/catalogs", WhatsAppCloudOperationsController.catalogs);
router.get("/catalogs/:catalogId/products", WhatsAppCloudOperationsController.catalogProducts);
router.get("/numbers/:numberId/profile", WhatsAppCloudOperationsController.profile);
router.post("/numbers/:numberId/profile", WhatsAppCloudOperationsController.profile);
router.get("/numbers/:numberId/health", WhatsAppCloudOperationsController.health);
router.get("/numbers/:numberId/blocked-users", WhatsAppCloudOperationsController.blockUsers);
router.post("/numbers/:numberId/blocked-users", WhatsAppCloudOperationsController.blockUsers);
router.delete("/numbers/:numberId/blocked-users", WhatsAppCloudOperationsController.blockUsers);
router.delete("/media/:mediaId", WhatsAppCloudOperationsController.deleteMedia);

export default router;
