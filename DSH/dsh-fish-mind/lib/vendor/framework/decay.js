import { clamp01 } from './encoder.js';
/** 层级保留期（毫秒）：热 7 天，温 90 天，冷永久 */
export const LAYER_TTL = {
    hot: 7 * 24 * 3600 * 1000,
    warm: 90 * 24 * 3600 * 1000,
};
/** 艾宾浩斯保留率：R = e^(-Δt / (τ × S))，S 为记忆强度（保护系数） */
export function retention(rec, now) {
    const dt = Math.max(0, now - rec.lastAccessedAt);
    // 强度 = 基础重要度 + 访问频次加成 + 情绪唤醒加成
    const strength = clamp01(rec.importance * 0.6 + Math.min(0.25, rec.accessCount * 0.05) + (rec.emotion?.arousal ?? 0) * 0.15) + 0.05;
    const tau = LAYER_TTL.hot; // 以 7 天为半衰尺度
    return clamp01(Math.exp(-dt / (tau * strength * 10)));
}
export function decayWeight(rec, now) {
    return clamp01(rec.weight * 0.3 + retention(rec, now) * 0.7);
}
/** 根据创建时间与权重判断应处层级 */
export function targetLayer(rec, now) {
    const age = now - rec.createdAt;
    if (age <= LAYER_TTL.hot && rec.weight > 0.15)
        return 'hot';
    if (age <= LAYER_TTL.warm && rec.weight > 0.05)
        return 'warm';
    return 'cold';
}
/** 模糊化（要义式）：细节丢失、要义保留 —— 人脑忘的是细节，记得的是"有这么回事" */
export function blur(rec) {
    if (rec.originalContent)
        return rec; // 已模糊化
    const gist = rec.entities.length
        ? `${rec.entities.join('、')}${rec.emotion?.label ? '（当时' + rec.emotion.label + '）' : ''}——细节已模糊（约 ${new Date(rec.createdAt).toISOString().slice(0, 10)}）`
        : `模糊记忆（约 ${new Date(rec.createdAt).toISOString().slice(0, 10)}）`;
    return {
        ...rec,
        originalContent: rec.content,
        content: gist,
    };
}
/**
 * 干扰性遗忘（拟人）：相似的记忆互相竞争——新记忆巩固时，旧的相似记忆被抑制
 * （记得了新的版本，就记不清旧的版本）。返回被抑制的记录 id 列表。
 */
export function interfere(records, incoming, now = Date.now()) {
    const suppressed = [];
    for (const r of records) {
        if (r.id === incoming.id)
            continue;
        // 相似度 = max(文本 2-gram 重合, 实体 Jaccard) —— 改写版本文本不像但主体相同
        const gramSim = similarity2gram(incoming.content, r.content);
        const a = new Set(r.entities);
        const b = new Set(incoming.entities);
        let inter = 0;
        for (const e of a)
            if (b.has(e))
                inter++;
        const union = a.size + b.size - inter;
        const entitySim = union > 0 ? inter / union : 0;
        const sim = Math.max(gramSim, entitySim > 0.6 ? 0.55 : 0);
        if (typeof globalThis.__INTERFERE_DEBUG === 'function')
            globalThis.__INTERFERE_DEBUG(r.id.slice(-6), gramSim.toFixed(2), entitySim.toFixed(2), incoming.createdAt > r.createdAt);
        // >= ：同毫秒写入（内存操作极快，时间戳常相等）时新版本同样覆盖旧版本
        if (sim > 0.5 && incoming.createdAt >= r.createdAt) {
            // 抑制量与相似度成正比；情绪记忆抗干扰（情绪强的事不容易被挤掉）
            const resist = 1 - (r.emotion ? Math.abs(r.emotion.valence) * 0.5 + r.emotion.arousal * 0.2 : 0);
            r.weight = Math.max(0.02, r.weight - sim * 0.25 * resist);
            suppressed.push(r.id);
        }
    }
    return suppressed;
}
// similarity2gram 从 salience.ts 引入（避免循环依赖放这里会重，直接本地实现轻量版）
function similarity2gram(a, b) {
    const grams = (s) => {
        const t = s.replace(/\s+/g, '').toLowerCase();
        const set = new Set();
        for (let i = 0; i + 2 <= t.length; i++)
            set.add(t.slice(i, i + 2));
        return set;
    };
    const ga = grams(a);
    const gb = grams(b);
    if (!ga.size || !gb.size)
        return 0;
    let hit = 0;
    for (const g of ga)
        if (gb.has(g))
            hit++;
    return hit / Math.max(ga.size, gb.size);
}
//# sourceMappingURL=decay.js.map