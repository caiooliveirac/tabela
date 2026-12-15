import { Router, type Request, type Response } from "express";
import { eq, and, desc } from "drizzle-orm";
import { z } from "zod";
import { db } from "../index.js";
import { chefiaAlerts } from "../db/schema.js";
import { broadcast } from "../ws/handler.js";
import { enforceChefiaPin, pinDispensado, realName } from "../lib/chefiaGuard.js";

const router = Router();

const createChefiaSchema = z.object({
    mensagem: z.string().min(1, "Mensagem obrigatória"),
    autor: realName("Nome"),
});

const updateChefiaSchema = z.object({
    mensagem: z.string().min(1, "Mensagem obrigatória"),
    autor: realName("Nome"),
    pin: z.string().optional(), // ausente só vale com o chefe da 2031 (pinDispensado)
});

const removeChefiaSchema = z.object({
    removidoPor: realName("Operador"),
    pin: z.string().optional(), // ausente só vale com o chefe da 2031 (pinDispensado)
});

// GET /api/chefia/pin — a tela pula o PIN para o chefe na Mesa da 2031
router.get("/pin", (req: Request, res: Response) => {
    res.set("Cache-Control", "no-store");
    res.json({ dispensado: pinDispensado(req) });
});

// GET /api/chefia — todos os alertas ativos
router.get("/", async (_req: Request, res: Response) => {
    try {
        const rows = await db
            .select()
            .from(chefiaAlerts)
            .where(eq(chefiaAlerts.ativo, true))
            .orderBy(desc(chefiaAlerts.timestamp));
        res.json(rows);
    } catch (err) {
        console.error("GET /chefia error:", err);
        res.status(500).json({ error: "Erro ao buscar alertas da chefia" });
    }
});

// POST /api/chefia — criar alerta
router.post("/", async (req: Request, res: Response) => {
    try {
        const data = createChefiaSchema.parse(req.body);
        const [row] = await db
            .insert(chefiaAlerts)
            .values({
                mensagem: data.mensagem,
                autor: data.autor,
            })
            .returning();
        broadcast({ type: "chefia:created", payload: row });
        res.status(201).json(row);
    } catch (err) {
        if (err instanceof z.ZodError) {
            res.status(400).json({ error: err.errors });
            return;
        }
        console.error("POST /chefia error:", err);
        res.status(500).json({ error: "Erro ao criar alerta da chefia" });
    }
});

// DELETE /api/chefia/:id — soft delete
router.delete("/:id", async (req: Request, res: Response) => {
    try {
        const id = parseInt(req.params.id as string, 10);
        if (isNaN(id)) {
            res.status(400).json({ error: "ID inválido" });
            return;
        }
        const data = removeChefiaSchema.parse(req.body);
        if (!(await enforceChefiaPin(req, res, data.pin))) return;
        const [row] = await db
            .update(chefiaAlerts)
            .set({
                ativo: false,
                removidoPor: data.removidoPor,
                removidoEm: new Date(),
            })
            .where(and(eq(chefiaAlerts.id, id), eq(chefiaAlerts.ativo, true)))
            .returning();

        if (!row) {
            res.status(404).json({ error: "Alerta não encontrado ou já removido" });
            return;
        }

        broadcast({ type: "chefia:removed", payload: row });
        res.json(row);
    } catch (err) {
        if (err instanceof z.ZodError) {
            res.status(400).json({ error: err.errors });
            return;
        }
        console.error("DELETE /chefia error:", err);
        res.status(500).json({ error: "Erro ao remover alerta da chefia" });
    }
});

// PATCH /api/chefia/:id — editar alerta
router.patch("/:id", async (req: Request, res: Response) => {
    try {
        const id = parseInt(req.params.id as string, 10);
        if (isNaN(id)) {
            res.status(400).json({ error: "ID inválido" });
            return;
        }
        const data = updateChefiaSchema.parse(req.body);
        if (!(await enforceChefiaPin(req, res, data.pin))) return;
        const [row] = await db
            .update(chefiaAlerts)
            .set({
                mensagem: data.mensagem,
                autor: data.autor,
            })
            .where(and(eq(chefiaAlerts.id, id), eq(chefiaAlerts.ativo, true)))
            .returning();

        if (!row) {
            res.status(404).json({ error: "Alerta não encontrado" });
            return;
        }

        broadcast({ type: "chefia:updated", payload: row });
        res.json(row);
    } catch (err) {
        if (err instanceof z.ZodError) {
            res.status(400).json({ error: err.errors });
            return;
        }
        console.error("PATCH /chefia error:", err);
        res.status(500).json({ error: "Erro ao editar alerta da chefia" });
    }
});

export default router;
