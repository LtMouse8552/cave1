/** 情绪记忆重要度下限：重要情感事件不允许被早期衰减冲掉 */
const EMOTIONAL_MIN_IMPORTANCE = 0.6;
let seq = 0;
export function newId(prefix) {
    seq = (seq + 1) % 1_000_000;
    return `${prefix}-${Date.now().toString(36)}-${seq.toString(36)}`;
}
/**
 * 编码：将写入候选补全为完整记忆记录。
 * 初始权重 = 重要度 × 情绪唤醒加成（高唤醒记得更牢）。
 */
export function encode(req, now = Date.now()) {
    const importance = clamp01(req.importance);
    const emotion = req.emotion;
    const floor = req.kind === 'emotional' ? EMOTIONAL_MIN_IMPORTANCE : 0;
    const effImportance = Math.max(importance, floor);
    const arousalBoost = emotion ? Math.abs(emotion.arousal) * 0.2 : 0;
    return {
        id: newId('mem'),
        kind: req.kind,
        content: req.content,
        emotion,
        entities: [...new Set(req.entities)],
        importance: effImportance,
        weight: clamp01(effImportance + arousalBoost),
        accessCount: 0,
        source: req.source,
        createdAt: req.occurredAt ?? now,
        lastAccessedAt: req.occurredAt ?? now,
    };
}
export function clamp01(n) {
    return Math.min(1, Math.max(0, n));
}
/** 判断记忆分类：带强情绪的情景记忆自动升级为情绪记忆 */
export function classify(content, emotion) {
    if (emotion && (Math.abs(emotion.valence) > 0.6 || emotion.arousal > 0.7))
        return 'emotional';
    return 'episodic';
}
//# sourceMappingURL=encoder.js.map