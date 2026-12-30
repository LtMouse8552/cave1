import { encode } from '../framework/encoder.js';
import { builtinConsolidator } from '../framework/consolidator.js';
import { decayWeight, interfere } from '../framework/decay.js';
import { salienceScore, salienceWeightFactor } from '../framework/salience.js';
import { StarMap } from '../starmap/StarMap.js';
import { MemoryBank } from '../bank/MemoryBank.js';
import { builtinRetrieval } from './retrieval.js';
import { FishMemoryAdapter } from './FishMemoryAdapter.js';
/** 仅 L2 自我模型可写的命名空间 */
const PERSONALITY_NS = 'personality-core';
export class MemoryGateway {
    starmap;
    bank;
    retrieval;
    consolidation;
    fish;
    constructor(opts) {
        this.starmap = new StarMap();
        this.bank = new MemoryBank(opts.rootDir);
        this.retrieval = opts.retrieval ?? builtinRetrieval;
        this.consolidation = opts.consolidation ?? builtinConsolidator;
        this.fish = opts.fishMemory ?? new FishMemoryAdapter();
    }
    /** 启动加载（记忆库 + 星图持久化文件） */
    async load(starmapFile) {
        await this.bank.load();
        if (starmapFile) {
            try {
                const { readFile } = await import('node:fs/promises');
                const shape = JSON.parse(await readFile(starmapFile, 'utf-8'));
                this.starmap.load(shape);
            }
            catch {
                // 首次启动无星图文件
            }
        }
    }
    /** 持久化（记忆库 + 星图） */
    async save(starmapFile) {
        await this.bank.save();
        if (starmapFile) {
            const { writeFile, mkdir } = await import('node:fs/promises');
            const { dirname } = await import('node:path');
            await mkdir(dirname(starmapFile), { recursive: true });
            await writeFile(starmapFile, JSON.stringify(this.starmap.export(), null, 2), 'utf-8');
        }
    }
    // ---------- 1. 写入候选 ----------
    async write(req, caller) {
        if (req.source === PERSONALITY_NS && caller && caller !== 'self-model') {
            throw new Error(`L4 权限拒绝：${caller} 无权写入 ${PERSONALITY_NS} 命名空间`);
        }
        const existing = this.bank.all();
        // 显著性门控（拟人化记忆产生）：重复内容不重记，改为重访巩固（学习策略）
        const gate = salienceScore(req.content, req.importance, req.emotion, existing);
        if (gate.duplicateOf) {
            this.bank.touch(gate.duplicateOf.id);
            const dup = this.bank.get(gate.duplicateOf.id);
            // 星图照常连边（这次对话的新实体可能与旧记忆产生新联想）
            const nodeIds = [];
            for (const e of req.entities) {
                const n = this.starmap.ensureNode(e, 'entity');
                this.starmap.linkRecordToNode(n.id, dup.id);
                this.starmap.addEdge(this.starmap.ensureNode(dup.content.slice(0, 24), 'event').id, n.id, 'entity', 0.3);
                nodeIds.push(n.id);
            }
            this.starmap.connectOnWrite(nodeIds, req.emotion);
            return { id: dup.id, layer: this.layerOf(dup.id), starmapNodeIds: nodeIds };
        }
        const record = encode(req);
        // 门控：琐事留淡痕（权重打折 → 几轮衰减自然淡忘），重要/新颖/情绪强的事全额入存
        record.weight = Math.max(0.05, record.weight * salienceWeightFactor(gate.score));
        record.importance = Math.max(0.05, record.importance * (0.5 + gate.score * 0.5));
        this.bank.put(record);
        // 干扰性遗忘（拟人）：新记忆巩固时，被它覆盖的旧相似记忆被抑制
        interfere(existing, record);
        // 星图：实体节点 + 事件节点 + 连边
        const nodeIds = [];
        const eventNode = this.starmap.ensureNode(record.content.slice(0, 24), 'event');
        this.starmap.linkRecordToNode(eventNode.id, record.id);
        eventNode.baseActivation = record.weight;
        nodeIds.push(eventNode.id);
        for (const e of record.entities) {
            const n = this.starmap.ensureNode(e, 'entity');
            this.starmap.linkRecordToNode(n.id, record.id);
            this.starmap.addEdge(e === record.entities[0] ? eventNode.id : n.id, n.id, 'entity', 0.5);
            nodeIds.push(n.id);
        }
        this.starmap.connectOnWrite(nodeIds, record.emotion);
        return { id: record.id, layer: this.layerOf(record.id), starmapNodeIds: nodeIds };
    }
    // ---------- 2. 检索请求 ----------
    async recall(req) {
        const hits = this.retrieval.recall(req, this.starmap, this.bank);
        if (hits.length > 0) {
            for (const h of hits) {
                const rec = this.bank.get(h.record.id);
                if (rec?.originalContent && h.activation > 0.45) {
                    // 再学习效应（拟人遗忘的关键：忘掉的记忆线索对了能再想起来）
                    // 模糊记忆被强线索命中 → 细节部分恢复（想起来了！），权重回补
                    rec.content = rec.originalContent.slice(0, 120);
                    rec.weight = Math.min(1, rec.weight + 0.25);
                    this.bank.put(rec);
                }
                else {
                    this.bank.touch(h.record.id);
                }
            }
            return hits;
        }
        // 未命中 → fish-memory 降级后备，结果补录进新系统
        if (await this.fish.available()) {
            const fallback = await this.fish.query(req);
            for (const hit of fallback) {
                await this.write({
                    content: hit.record.content,
                    kind: hit.record.kind,
                    emotion: hit.record.emotion,
                    entities: hit.record.entities,
                    importance: Math.max(0.3, hit.record.importance),
                    source: 'fish-memory-backfill',
                    occurredAt: hit.record.createdAt,
                });
            }
            return fallback;
        }
        return [];
    }
    // ---------- 3. 巩固请求 ----------
    async consolidate(req = {}) {
        const since = req.since ?? 0;
        const candidates = this.bank.all().filter((r) => (r.kind === 'episodic' || r.kind === 'emotional') && r.createdAt >= since);
        if (!candidates.length)
            return { promoted: 0, semanticCreated: 0, edgesAdded: 0 };
        const { semantic, edges } = this.consolidation.consolidate(candidates);
        let semanticCreated = 0;
        let edgesAdded = 0;
        for (const s of semantic) {
            await this.write({
                content: s.content,
                kind: 'semantic',
                entities: s.entities,
                importance: 0.7,
                source: 'consolidation',
            });
            semanticCreated++;
        }
        for (const e of edges) {
            const from = this.starmap.ensureNode(e.fromLabel, 'entity');
            const to = this.starmap.ensureNode(e.toLabel, 'entity');
            this.starmap.addEdge(from.id, to.id, e.type, e.strength);
            edgesAdded++;
        }
        // 原情景记忆降级至温存储（内容保留，标记叙事来源）
        let promoted = 0;
        for (const s of semantic) {
            for (const id of s.sourceRecordIds) {
                const rec = this.bank.get(id);
                if (rec && !rec.narrative) {
                    rec.narrative = s.content.slice(0, 40);
                    this.bank.put(rec);
                    promoted++;
                }
            }
        }
        this.bank.reorganize();
        return { promoted, semanticCreated, edgesAdded };
    }
    // ---------- 4. 衰减/遗忘请求 ----------
    async decay(now = Date.now()) {
        let demoted = 0;
        let blurred = 0;
        let archived = 0;
        for (const rec of this.bank.all()) {
            const before = this.layerOf(rec.id);
            rec.weight = decayWeight(rec, now);
            this.bank.put(rec, now);
            const after = this.layerOf(rec.id);
            if (before !== after) {
                demoted++;
                if (after === 'cold')
                    archived++;
            }
            const final = this.bank.get(rec.id);
            if (final.originalContent && !before.includes('blurred'))
                blurred++;
        }
        return { demoted, blurred, archived };
    }
    layerOf(id) {
        for (const layer of ['hot', 'warm', 'cold']) {
            if (this.bank.byLayer(layer).some((r) => r.id === id))
                return layer;
        }
        return 'hot';
    }
}
//# sourceMappingURL=MemoryGateway.js.map