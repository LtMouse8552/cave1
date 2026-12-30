/**
 * fish-memory 兼容适配器（旧插件降级后备）
 * 新记忆模块未命中时，网关降级调用 dsh-fish-memory（1.5.1）作为后备检索。
 *
 * 真实接口（调查自 lib/index.js @1.5.1）：
 *   · 存储：`$DSH_HOME/fish-memory/<会话id>.json`，每会话一个库文件
 *   · 结构：{ version, purgeEpoch, policy, memories, traces, deleted }
 *   · 单条记忆：{ id, text, at, createdAt, category, importance, emotion, tags, source }
 *     category ∈ 'stable_profile' | 'event'；emotion 多为 null；tags 为检索词
 *   · 读取：直接扫描所有库文件（只读，不写 fish-memory 的文件，避免与其原子写冲突）
 *
 * 打分沿用其思路的简化版：线索命中 × 稀有度(出现该词的库越少越值钱) + 新鲜度 + 重要度。
 */
import { promises as fs } from 'node:fs';
import { join, basename } from 'node:path';
function fishToRecord(e, sessionId) {
    const kind = e.category === 'stable_profile' ? 'semantic' : 'episodic';
    const created = Date.parse(e.createdAt || e.at || '') || 0;
    return {
        id: `fish:${sessionId}:${e.id}`,
        kind,
        content: e.text,
        entities: (e.tags ?? []).slice(0, 4),
        importance: Math.max(0.3, Math.min(1, e.importance ?? 0.5)),
        weight: Math.max(0.3, Math.min(1, e.importance ?? 0.5)),
        accessCount: 0,
        source: 'fish-memory',
        createdAt: created,
        lastAccessedAt: created,
    };
}
export class FishMemoryAdapter {
    config;
    constructor(config = {}) {
        this.config = config;
    }
    /** dataDir 缺省：本机 DSH_HOME 指向 D:\LtFish\.dsh，其余环境回退 ~/.dsh */
    get dataDir() {
        const explicit = this.config.dataDir;
        if (explicit)
            return explicit;
        return (process.env.DSH_HOME ??
            join(process.env.USERPROFILE ?? process.env.HOME ?? '.', '.dsh')) + '/fish-memory';
    }
    async available() {
        try {
            const files = (await fs.readdir(this.dataDir)).filter((f) => f.endsWith('.json'));
            return files.length > 0;
        }
        catch {
            return false;
        }
    }
    async query(req) {
        const limit = req.limit ?? 5;
        const cues = req.cues.map((c) => c.toLowerCase()).filter(Boolean);
        if (!cues.length)
            return [];
        let files;
        try {
            files = (await fs.readdir(this.dataDir)).filter((f) => f.endsWith('.json'));
        }
        catch {
            return [];
        }
        // 两遍扫描：先统计词的库级稀有度（出现在几个库里），再打分
        const perFile = [];
        const df = new Map();
        for (const f of files) {
            let store;
            try {
                store = JSON.parse(await fs.readFile(join(this.dataDir, f), 'utf-8'));
            }
            catch {
                continue; // 坏库跳过，不阻塞后备检索
            }
            const entries = Array.isArray(store?.memories) ? store.memories : [];
            if (!entries.length)
                continue;
            perFile.push({ sid: basename(f, '.json'), entries });
            const seen = new Set();
            for (const e of entries) {
                const hay = `${e.text ?? ''} ${(e.tags ?? []).join(' ')}`.toLowerCase();
                for (const c of cues) {
                    if (hay.includes(c) && !seen.has(c)) {
                        seen.add(c);
                        df.set(c, (df.get(c) ?? 0) + 1);
                    }
                }
            }
        }
        const now = Date.now();
        const hits = [];
        for (const { sid, entries } of perFile) {
            for (const e of entries) {
                const hay = `${e.text ?? ''} ${(e.tags ?? []).join(' ')}`.toLowerCase();
                let score = 0;
                for (const c of cues) {
                    if (!hay.includes(c))
                        continue;
                    // 稀有度：只在 1 个库里出现的词比到处出现的词值钱（IDF 思路）
                    const idf = Math.log(1 + perFile.length / (df.get(c) ?? 1));
                    score += 0.4 + 0.3 * idf;
                }
                if (score <= 0)
                    continue;
                const created = Date.parse(e.createdAt || e.at || '') || 0;
                const ageDays = created ? (now - created) / 86400000 : 30;
                const freshness = Math.exp(-ageDays / 60); // 60 天半衰的新鲜度
                const imp = Math.max(0.3, Math.min(1, e.importance ?? 0.5));
                const activation = Math.min(1, score * (0.4 + imp * 0.3) + freshness * 0.2);
                const record = fishToRecord(e, sid);
                hits.push({
                    record,
                    activation,
                    path: [`fish-memory:${sid}`],
                    source: 'fish-memory',
                });
            }
        }
        return hits.sort((a, b) => b.activation - a.activation).slice(0, limit);
    }
}
//# sourceMappingURL=FishMemoryAdapter.js.map