import { Router } from "express";

import { AdminAiController } from "../controllers/admin-ai.controller";
import { AdminFlowController } from "../controllers/admin-flow.controller";
import { AdminAiImportController } from "../controllers/admin-ai-import.controller";
import { AdminGuidedFlowController } from "../controllers/admin-guided-flow.controller";
import { AdminRagController } from "../controllers/admin-rag.controller";
import { requirePlanFeature } from "../middlewares/plan-entitlement.middleware";

/**
 * Capa de IA (fase 1: sugerencias).
 *
 * Todo está bajo `/admin/ai` y detrás del rol de administrador: el agente
 * solo ve el borrador en la bandeja, no configura el modelo ni la base de
 * conocimiento.
 */
const router = Router();

router.get("/", AdminAiController.index);
router.post("/settings", AdminAiController.saveSettings);
router.post("/settings/reset", AdminAiController.resetSettings);
router.post("/languages", AdminAiController.saveLanguages);
router.get("/flow-options", AdminAiController.flowOptions);
router.get("/welcome-flows", AdminAiController.welcomeFlows);
router.post("/welcome-flows", AdminAiController.saveWelcomeFlow);
router.get("/keyword-flows", AdminAiController.keywordFlows);
router.post("/automations/simulate", AdminAiController.simulateAutomation);
router.post("/keyword-flows", AdminAiController.saveKeywordFlow);
router.post("/keyword-flows/:id/toggle", AdminAiController.toggleKeywordFlow);
router.delete("/keyword-flows/:id", AdminAiController.deleteKeywordFlow);
router.get("/knowledge-flows", AdminAiController.knowledgeFlows);
router.post("/knowledge-flows", AdminAiController.saveKnowledgeFlow);

router.post("/knowledge", AdminAiController.createEntry);
router.get("/knowledge/:id", AdminAiController.showEditEntry);
router.post("/knowledge/delete-all", AdminAiController.deleteAllKnowledge);
router.post("/knowledge/:id", AdminAiController.updateEntry);
router.post("/knowledge/:id/active", AdminAiController.setEntryActive);
router.post("/knowledge/:id/delete", AdminAiController.deleteEntry);

/** Fuentes RAG: esta sección permanece deshabilitada hasta configurar el proveedor. */
router.use("/rag", requirePlanFeature("ragEnabled"));
router.get("/rag/documents", AdminRagController.list);
router.post("/rag/documents", AdminRagController.ingest);
router.post("/rag/documents/:id/retry", AdminRagController.retry);
router.delete("/rag/documents/:id", AdminRagController.remove);
router.post("/rag/numbers/:id/toggle", AdminRagController.toggleNumber);

/** Importar un documento de negocio y convertirlo en conocimiento/flujos. */
router.get("/guided-flows", AdminGuidedFlowController.index);
router.get("/guided-flows/new", AdminGuidedFlowController.newForm);
router.post("/guided-flows/generate", AdminGuidedFlowController.generate);
router.post(
    "/guided-flows/:id/revise",
    AdminGuidedFlowController.revise
);
router.post("/guided-flows", AdminGuidedFlowController.create);
router.get("/guided-flows/:id", AdminGuidedFlowController.editForm);
router.post("/guided-flows/:id", AdminGuidedFlowController.update);
router.post("/guided-flows/:id/toggle", AdminGuidedFlowController.toggle);
router.post("/guided-flows/:id/delete", AdminGuidedFlowController.remove);

router.get("/import", AdminAiImportController.form);
router.post("/import", AdminAiImportController.analyze);
router.post("/import/undo", AdminAiImportController.undo);
router.get("/import/:id", AdminAiImportController.showDraft);
router.get("/import/:id/edit", AdminAiImportController.editDraft);
router.post("/import/:id/edit", AdminAiImportController.updateDraft);
router.post("/import/:id/apply", AdminAiImportController.apply);

/** Consola de prueba: no guarda nada ni toca una conversación real. */
router.post("/test", AdminAiController.test);

/** Paquete inicial de flujos y base de conocimiento por vertical. */
router.get("/package", AdminFlowController.index);
router.post("/package/load", AdminFlowController.load);

/** Edición y activación de flujos (bienvenida incluida). */
router.post("/flows/toggle", AdminFlowController.toggleFlows);
router.post("/flows/:id/toggle", AdminFlowController.toggleFlow);
router.post("/flows/:id/delete", AdminFlowController.remove);
router.get("/flows/:id", AdminFlowController.edit);
router.post("/flows/:id", AdminFlowController.update);

export default router;
