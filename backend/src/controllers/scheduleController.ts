import { Request, Response } from 'express';
import { PrismaClient } from '@prisma/client';
import { Server } from 'socket.io';

const prisma = new PrismaClient();

// Helper to access IO instance (since it's initialized in index.ts)
// For a cleaner architecture, we might export a singleton or pass it around.
// For this refactor, we will accept io as an argument or export a setter if needed.
// However, since controllers are usually just functions, we can't easily inject io without a higher order function or class.
// Let's use a simple class approach or dependency injection function.

export class ScheduleController {
    private io: Server;

    constructor(io: Server) {
        this.io = io;
    }

    getSchedule = async (req: Request, res: Response) => {
        try {
            const resources = await prisma.resource.findMany({
                include: { operations: true }
            });
            
            // Flatten operations
            const operations: any[] = [];
            resources.forEach((r: any) => {
                if (r.operations) {
                    operations.push(...r.operations);
                }
            });

            // Fetch links
            const links = await prisma.link.findMany();

            // Mock KPI Generation
            const kpis: any[] = [];
            const nowSec = Math.floor(Date.now() / 1000);
            const startGen = nowSec - 48 * 3600;
            const endGen = nowSec + 120 * 3600; 

            resources.forEach((r: any) => {
                for (let t = startGen; t <= endGen; t += 3600 * 4) {
                    kpis.push({
                        resourceId: r.id,
                        date: new Date(t * 1000).toISOString(),
                        loadPct: Math.floor(Math.random() * 100),
                        inventoryQty: Math.floor(Math.random() * 500),
                        latenessMin: 0
                    });
                }
            });

            res.json({
                resources: resources.map((r: any) => ({ ...r, operations: undefined })),
                operations,
                links, 
                kpis
            });
        } catch (e) {
            console.error(e);
            res.status(500).json({ error: "获取排程失败" });
        }
    };

    dragOperation = async (req: Request, res: Response) => {
        const { opId, newResourceId, newStartSec, newEndSec } = req.body;
        console.log(`[DragUpdate] Op ${opId}: Res=${newResourceId}, Start=${newStartSec}, End=${newEndSec}`);
        
        if (!opId || !newResourceId || !newStartSec) {
            console.warn(`[DragUpdate] Missing fields: opId=${!!opId}, res=${!!newResourceId}, start=${!!newStartSec}`);
            res.status(400).json({ error: "缺少必要字段" });
            return;
        }

        try {
            const updatedOp = await prisma.operation.update({
                where: { id: opId },
                data: {
                    resourceId: newResourceId !== undefined ? newResourceId : undefined,
                    startSec: newStartSec !== undefined ? newStartSec : undefined,
                    endSec: newEndSec !== undefined ? newEndSec : undefined,
                    locked: req.body.locked !== undefined ? req.body.locked : undefined
                }
            });

            console.log(`[DragUpdate] Successfully updated Op ${opId}`);
            res.json({
                changedOperations: [updatedOp],
                newKPIs: []
            });
            
            this.io.emit('schedule:update', {
                type: 'drag',
                payload: { opId, newResourceId, newStartSec, newEndSec }
            });
            
        } catch (e) {
            console.error(`[DragUpdate] Error updating Op ${opId}`, e);
            res.status(500).json({ error: "更新工单失败" });
        }
    };

    batchDragOperations = async (req: Request, res: Response) => {
        const { updates } = req.body;
        console.log(`[BatchUpdate] Received ${updates?.length} updates`);
        
        if (!updates || !Array.isArray(updates)) {
            console.warn(`[BatchUpdate] Invalid updates payload`, updates);
            res.status(400).json({ error: "缺少 updates 数据" });
            return;
        }

        try {
            const results = await prisma.$transaction(
                updates.map((up: any) => {
                    console.log(`[BatchUpdate] Processing Op ${up.opId}: Res=${up.newResourceId}, Start=${up.newStartSec}, End=${up.newEndSec}`);
                    return prisma.operation.update({
                        where: { id: up.opId },
                        data: {
                            resourceId: up.newResourceId !== undefined ? up.newResourceId : undefined,
                            startSec: up.newStartSec !== undefined ? up.newStartSec : undefined,
                            endSec: up.newEndSec !== undefined ? up.newEndSec : undefined,
                            locked: up.locked !== undefined ? up.locked : undefined
                        }
                    });
                })
            );

            console.log(`[BatchUpdate] Successfully committed ${results.length} updates`);
            res.json({
                changedOperations: results,
                newKPIs: []
            });
            
            this.io.emit('schedule:update', {
                type: 'batch-drag',
                payload: { updates }
            });
            
        } catch (e) {
            console.error("[BatchUpdate] Transaction error", e);
            res.status(500).json({ error: "批量更新工单失败" });
        }
    };

    deleteOperation = async (req: Request, res: Response) => {
        const { id } = req.params;
        if (!id || typeof id !== 'string') {
             res.status(400).json({ error: "ID 缺失或无效" });
             return;
        }
        
        try {
            await prisma.link.deleteMany({
                where: {
                    OR: [
                        { fromOpId: id },
                        { toOpId: id }
                    ]
                }
            });

            await prisma.operation.delete({
                where: { id }
            });
            
            res.json({ status: 'ok', id });
            
            this.io.emit('schedule:update', {
                type: 'delete',
                payload: { opId: id }
            });
        } catch (e) {
            console.error("Delete failed", e);
            res.status(500).json({ error: "删除工单失败" });
        }
    };

    clearSchedule = async (req: Request, res: Response) => {
        try {
            await prisma.link.deleteMany();
            await prisma.operation.deleteMany();
            // We usually keep resources or clear them. A blank slate usually means sweeping everything.
            await prisma.resource.deleteMany();
            
            res.json({ status: 'ok' });
            
            this.io.emit('schedule:update', {
                type: 'clear'
            });
        } catch (e) {
            console.error(e);
            res.status(500).json({ error: "清空排程失败" });
        }
    };

    importSchedule = async (req: Request, res: Response) => {
        const { resources, operations, links } = req.body;
        
        try {
            // Transaction to clear and insert
            await prisma.$transaction(async (tx) => {
                await tx.link.deleteMany();
                await tx.operation.deleteMany();
                await tx.resource.deleteMany();

                if (resources && resources.length > 0) {
                    // Extract only fields present in DB to avoid createdAt/updatedAt issues
                    const resourceData = resources.map((r: any) => ({
                        id: r.id,
                        name: r.name,
                        group: r.group
                    }));
                    await tx.resource.createMany({ data: resourceData });
                }
                if (operations && operations.length > 0) {
                    const opData = operations.map((o: any) => ({
                        id: o.id,
                        orderId: o.orderId,
                        resourceId: o.resourceId,
                        startSec: o.startSec,
                        endSec: o.endSec,
                        qty: o.qty,
                        colour: o.colour,
                        locked: o.locked,
                        progress: o.progress
                    }));
                    await tx.operation.createMany({ data: opData });
                }
                if (links && links.length > 0) {
                    const linkData = links.map((l: any) => ({
                        id: l.id,
                        fromOpId: l.fromOpId,
                        toOpId: l.toOpId,
                        type: l.type,
                        offsetSec: l.offsetSec
                    }));
                    await tx.link.createMany({ data: linkData });
                }
            });

            res.json({ status: 'ok' });
            this.io.emit('schedule:update', { type: 'import' });
        } catch (e) {
            console.error(e);
            res.status(500).json({ error: "导入排程失败" });
        }
    };
}
