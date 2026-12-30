export const builtinRetrieval = {
    name: 'builtin-star-spread',
    recall(req, map, bank) {
        const limit = req.limit ?? 5;
        const minActivation = req.minActivation ?? 0.15;
        // 1. 种子定位：线索词匹配星图节点（实体/概念/事件 label）
        const seeds = req.cues.flatMap((cue) => map.findNodes(cue));
        if (!seeds.length)
            return [];
        // 2. 激活扩散（情绪共振边带当前心情加成）
        const spread = map.spread(seeds, { minActivation, emotion: req.emotion });
        // 3. 取回节点挂载的记忆，综合排序
        const hits = [];
        for (const { node, activation, path } of spread.values()) {
            for (const recordId of node.recordIds) {
                const record = bank.get(recordId);
                if (!record)
                    continue;
                // 心情微调：情绪相近的记忆在当下更容易被想起（重写微调的检索侧）
                let moodBoost = 0;
                if (req.emotion && record.emotion) {
                    const v = 1 - Math.abs((req.emotion.valence ?? 0) - record.emotion.valence);
                    const a = 1 - Math.abs((req.emotion.arousal ?? 0) - record.emotion.arousal);
                    moodBoost = (v + a) * 0.05;
                }
                hits.push({
                    record,
                    activation: Math.min(1, activation * (0.6 + record.weight * 0.4) + moodBoost),
                    path,
                    source: 'memory-framework',
                });
            }
        }
        return hits.sort((a, b) => b.activation - a.activation).slice(0, limit);
    },
};
//# sourceMappingURL=retrieval.js.map