export const builtinConsolidator = {
    name: 'builtin-narrative',
    consolidate(records) {
        // 按共享实体分组：同实体 ≥2 条情景记忆 → 归纳为一条语义记忆
        const byEntity = new Map();
        for (const r of records) {
            if (r.kind !== 'episodic' && r.kind !== 'emotional')
                continue;
            for (const e of r.entities) {
                const list = byEntity.get(e) ?? [];
                list.push(r);
                byEntity.set(e, list);
            }
        }
        const semantic = [];
        const edges = [];
        const seen = new Set();
        for (const [entity, list] of byEntity) {
            const uniq = dedupeById(list);
            if (uniq.length < 2)
                continue;
            const groupKey = uniq.map((r) => r.id).sort().join('|');
            if (seen.has(groupKey))
                continue;
            seen.add(groupKey);
            semantic.push({
                content: this.summarize(uniq),
                entities: [...new Set(uniq.flatMap((r) => r.entities))],
                sourceRecordIds: uniq.map((r) => r.id),
            });
            // 实体 ↔ 叙事主题连边
            for (const r of uniq) {
                for (const other of r.entities) {
                    if (other !== entity) {
                        edges.push({ fromLabel: entity, toLabel: other, type: 'entity', strength: 0.3 + 0.1 * uniq.length });
                    }
                }
            }
        }
        return { semantic, edges };
    },
    summarize(records) {
        // 零依赖摘要：取各条主干（截断），以实体为视角归并
        const parts = records
            .slice(0, 5)
            .map((r) => r.content.replace(/\s+/g, ' ').slice(0, 40));
        const ents = [...new Set(records.flatMap((r) => r.entities))].slice(0, 3).join('、');
        return `关于${ents}的长期事实（归纳自${records.length}条经历）：${parts.join('；')}。`;
    },
};
function dedupeById(list) {
    const map = new Map();
    for (const r of list)
        map.set(r.id, r);
    return [...map.values()];
}
//# sourceMappingURL=consolidator.js.map