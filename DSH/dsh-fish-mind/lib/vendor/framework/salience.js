/** 与库中已有记录的最大 2-gram 重合率（0~1），用于新颖性 */
export function similarity2gram(a, b) {
    const grams = (s) => {
        const t = s.replace(/\s+/g, '');
        const set = new Set();
        for (let i = 0; i + 2 <= t.length; i++)
            set.add(t.slice(i, i + 2));
        return set;
    };
    const ga = grams(a.toLowerCase());
    const gb = grams(b.toLowerCase());
    if (!ga.size || !gb.size)
        return 0;
    let hit = 0;
    for (const g of ga)
        if (gb.has(g))
            hit++;
    return hit / Math.max(ga.size, gb.size);
}
export function emotionIntensity(e) {
    if (!e)
        return 0;
    return Math.min(1, Math.abs(e.valence) * 0.6 + e.arousal * 0.4);
}
/** 三因素显著性分 */
export function salienceScore(content, importance, emotion, existing) {
    // 新颖性：与最近 50 条记忆比 2-gram 重合，取最大
    let maxSim = 0;
    let duplicateOf;
    for (const r of existing.slice(-50)) {
        const sim = similarity2gram(content, r.content);
        if (sim > maxSim) {
            maxSim = sim;
            duplicateOf = r;
        }
    }
    const novelty = 1 - maxSim;
    const emotionI = emotionIntensity(emotion);
    const score = novelty * 0.4 + emotionI * 0.35 + Math.min(1, importance) * 0.25;
    return { score: Math.max(0, Math.min(1, score)), novelty, duplicateOf: maxSim > 0.72 ? duplicateOf : undefined };
}
/** 门控 → 初始权重系数 */
export function salienceWeightFactor(score) {
    if (score >= 0.35)
        return 1;
    if (score >= 0.2)
        return 0.4;
    return 0.1;
}
//# sourceMappingURL=salience.js.map