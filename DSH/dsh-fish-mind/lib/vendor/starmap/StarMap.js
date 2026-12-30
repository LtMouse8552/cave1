import { newId } from '../framework/encoder.js';
export class StarMap {
    nodes = new Map();
    edges = [];
    /** label → node id 索引 */
    byLabel = new Map();
    /** 邻接索引：nodeId → 出入边列表（spread 从 O(V×E) 降为 O(V+deg)，脏时惰性重建） */
    adj = null;
    dirty = false;
    constructor(init) {
        if (init)
            this.load(init);
    }
    load({ nodes, edges }) {
        this.nodes.clear();
        this.byLabel.clear();
        this.edges = [];
        for (const n of nodes) {
            this.nodes.set(n.id, n);
            this.byLabel.set(n.label, n.id);
        }
        this.edges = edges;
        this.adj = null;
        this.dirty = false;
    }
    /** 邻接索引（脏时重建一次；之后每节点只摸自己的边） */
    adjacency() {
        if (!this.adj) {
            const map = new Map();
            for (const e of this.edges) {
                let a = map.get(e.from);
                if (!a)
                    map.set(e.from, (a = []));
                a.push(e);
                let b = map.get(e.to);
                if (!b)
                    map.set(e.to, (b = []));
                b.push(e);
            }
            this.adj = map;
        }
        return this.adj;
    }
    export() {
        return { nodes: [...this.nodes.values()], edges: [...this.edges] };
    }
    get isDirty() {
        return this.dirty;
    }
    ensureNode(label, type) {
        const existing = this.byLabel.get(label);
        if (existing)
            return this.nodes.get(existing);
        const node = {
            id: newId('star'),
            type,
            label,
            recordIds: [],
            baseActivation: 0.1,
            createdAt: Date.now(),
        };
        this.nodes.set(node.id, node);
        this.byLabel.set(label, node.id);
        this.dirty = true;
        return node;
    }
    /** 种子定位：label 与线索双向包含（"下雪"→"雪"，"主人"→"主人说…"事件节点） */
    findNodes(label) {
        const key = label.toLowerCase();
        if (!key)
            return [];
        const exact = this.byLabel.get(key) ?? this.byLabel.get(label);
        const hits = [];
        const seen = new Set();
        if (exact) {
            hits.push(this.nodes.get(exact));
            seen.add(exact);
        }
        for (const [lbl, id] of this.byLabel) {
            if (seen.has(id))
                continue;
            const low = lbl.toLowerCase();
            if (low.includes(key) || key.includes(low)) {
                hits.push(this.nodes.get(id));
                seen.add(id);
            }
            if (hits.length >= 8)
                break;
        }
        return hits;
    }
    addEdge(from, to, type, strength) {
        if (from === to)
            return;
        const existing = this.edges.find((e) => e.from === from && e.to === to && e.type === type);
        if (existing) {
            existing.strength = Math.min(1, existing.strength + strength * 0.5);
        }
        else {
            this.edges.push({ from, to, type, strength: Math.max(0, Math.min(1, strength)), createdAt: Date.now() });
        }
        this.adj = null; // 邻接索引失效，下次 spread 惰性重建
        this.dirty = true;
    }
    linkRecordToNode(nodeId, recordId) {
        const node = this.nodes.get(nodeId);
        if (!node || node.recordIds.includes(recordId))
            return;
        node.recordIds.push(recordId);
        this.dirty = true;
    }
    /** 写入时的自然连边：同实体的记忆间生成时间边；情绪相近生成共振边 */
    connectOnWrite(nodeIds, emotion) {
        for (let i = 0; i < nodeIds.length; i++) {
            for (let j = i + 1; j < nodeIds.length; j++) {
                this.addEdge(nodeIds[i], nodeIds[j], 'temporal', 0.4);
            }
        }
        if (emotion) {
            for (const id of nodeIds) {
                const node = this.nodes.get(id);
                if (!node || node.type !== 'event')
                    continue;
                for (const other of this.nodes.values()) {
                    if (other.id === id || other.type !== 'event' || !other.recordIds.length)
                        continue;
                    if (Math.abs(other.baseActivation - emotion.arousal) < 0.2) {
                        this.addEdge(id, other.id, 'emotional', 0.3);
                    }
                }
            }
        }
    }
    /**
     * 激活扩散：从种子节点 BFS 游走，能量沿边衰减。
     * 情绪共振边在提供当前心情时获得加成（顺情绪边激活同类记忆）。
     */
    spread(seeds, opts) {
        const maxHops = opts.maxHops ?? 3;
        const results = new Map();
        const queue = seeds.map((s) => ({
            id: s.id,
            energy: Math.max(s.baseActivation, 0.8),
            path: [s.label],
            hop: 0,
        }));
        const visited = new Map();
        while (queue.length) {
            const cur = queue.shift();
            const prev = visited.get(cur.id) ?? 0;
            if (cur.energy <= prev || cur.energy < opts.minActivation)
                continue;
            visited.set(cur.id, cur.energy);
            const node = this.nodes.get(cur.id);
            if (node && !results.has(cur.id)) {
                results.set(cur.id, { node, activation: cur.energy, path: cur.path });
            }
            if (cur.hop >= maxHops)
                continue;
            const adj = this.adjacency().get(cur.id);
            if (!adj)
                continue;
            for (const edge of adj) {
                const nextId = edge.from === cur.id ? edge.to : edge.to === cur.id ? edge.from : null;
                if (!nextId)
                    continue;
                let transfer = edge.strength * 0.6;
                if (edge.type === 'emotional' && opts.emotion)
                    transfer *= 1.5; // 情绪共振加成
                const nextEnergy = cur.energy * transfer;
                if (nextEnergy < opts.minActivation)
                    continue;
                const nextNode = this.nodes.get(nextId);
                if (!nextNode)
                    continue;
                queue.push({ id: nextId, energy: nextEnergy, path: [...cur.path, nextNode.label], hop: cur.hop + 1 });
            }
        }
        return results;
    }
}
//# sourceMappingURL=StarMap.js.map