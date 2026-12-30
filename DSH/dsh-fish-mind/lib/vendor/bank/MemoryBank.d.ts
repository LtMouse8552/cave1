import type { MemoryRecord, MemoryLayer } from '../types.js';
export interface BankPersistShape {
    hot: MemoryRecord[];
    warm: MemoryRecord[];
    cold: MemoryRecord[];
}
export declare class MemoryBank {
    private layers;
    private rootDir;
    private saveTimer;
    /** 落盘节流（毫秒） */
    private flushIntervalMs;
    constructor(rootDir: string, flushIntervalMs?: number);
    /** 启动时从磁盘加载三层存储 */
    load(): Promise<void>;
    private fileOf;
    /** 写入/更新记录：自动归层 */
    put(record: MemoryRecord, now?: number): void;
    get(id: string): MemoryRecord | undefined;
    all(): MemoryRecord[];
    byLayer(layer: MemoryLayer): MemoryRecord[];
    /** 检索命中：提升访问计数与权重（记忆越想越牢） */
    touch(id: string, now?: number): void;
    /** 全库按层级重排（衰减请求调用） */
    reorganize(now?: number): void;
    private scheduleSave;
    save(): Promise<void>;
}
