/**
 * 记忆库（Memory Bank · 物理存储）
 * 热存储（≤7天高权重）/ 温存储（长期事实）/ 冷存储（归档+模糊化）。
 * 零依赖：JSON 文件落盘，按层分文件；写操作内存即时生效，落盘节流。
 */
import { promises as fs } from 'node:fs';
import { join } from 'node:path';
import { targetLayer, blur } from '../framework/decay.js';
export class MemoryBank {
    layers = {
        hot: new Map(),
        warm: new Map(),
        cold: new Map(),
    };
    rootDir;
    saveTimer = null;
    /** 落盘节流（毫秒） */
    flushIntervalMs;
    constructor(rootDir, flushIntervalMs = 5000) {
        this.rootDir = rootDir;
        this.flushIntervalMs = flushIntervalMs;
    }
    /** 启动时从磁盘加载三层存储 */
    async load() {
        await fs.mkdir(this.rootDir, { recursive: true });
        for (const layer of ['hot', 'warm', 'cold']) {
            const file = this.fileOf(layer);
            try {
                const raw = await fs.readFile(file, 'utf-8');
                const list = JSON.parse(raw);
                this.layers[layer] = new Map(list.map((r) => [r.id, r]));
            }
            catch {
                // 文件不存在或损坏：从空层开始（不覆盖旧文件，等首次 save）
            }
        }
    }
    fileOf(layer) {
        return join(this.rootDir, `${layer}.json`);
    }
    /** 写入/更新记录：自动归层 */
    put(record, now = Date.now()) {
        // 先从所有层移除，再放入目标层
        for (const map of Object.values(this.layers))
            map.delete(record.id);
        const layer = targetLayer(record, now);
        const final = layer === 'cold' && record.weight < 0.08 ? blur(record) : record;
        this.layers[layer].set(final.id, final);
        this.scheduleSave();
    }
    get(id) {
        for (const map of Object.values(this.layers)) {
            const hit = map.get(id);
            if (hit)
                return hit;
        }
        return undefined;
    }
    all() {
        return [...this.layers.hot.values(), ...this.layers.warm.values(), ...this.layers.cold.values()];
    }
    byLayer(layer) {
        return [...this.layers[layer].values()];
    }
    /** 检索命中：提升访问计数与权重（记忆越想越牢） */
    touch(id, now = Date.now()) {
        const rec = this.get(id);
        if (!rec)
            return;
        rec.accessCount += 1;
        rec.lastAccessedAt = now;
        rec.weight = Math.min(1, rec.weight + 0.1);
        this.put(rec, now);
    }
    /** 全库按层级重排（衰减请求调用） */
    reorganize(now = Date.now()) {
        for (const rec of this.all())
            this.put(rec, now);
    }
    scheduleSave() {
        if (this.saveTimer)
            return;
        this.saveTimer = setTimeout(() => {
            this.saveTimer = null;
            void this.save();
        }, this.flushIntervalMs);
        // 防止阻止进程退出
        this.saveTimer.unref?.();
    }
    async save() {
        await fs.mkdir(this.rootDir, { recursive: true });
        for (const layer of ['hot', 'warm', 'cold']) {
            const file = this.fileOf(layer);
            const tmp = `${file}.tmp`;
            await fs.writeFile(tmp, JSON.stringify(this.byLayer(layer), null, 2), 'utf-8');
            await fs.rename(tmp, file);
        }
    }
}
//# sourceMappingURL=MemoryBank.js.map