/**
 * dsh-memory-framework 出口
 * 组装 记忆框架 / 星图 / 记忆库 / 记忆网关，对外暴露 createMemorySystem。
 */
import { MemoryGateway } from './gateway/MemoryGateway.js';
import { StarMap } from './starmap/StarMap.js';
import { MemoryBank } from './bank/MemoryBank.js';
import { FishMemoryAdapter } from './gateway/FishMemoryAdapter.js';
import { builtinRetrieval } from './gateway/retrieval.js';
import { builtinConsolidator } from './framework/consolidator.js';
import { encode, classify } from './framework/encoder.js';
import { decayWeight, retention, targetLayer, blur, LAYER_TTL } from './framework/decay.js';
import type * as T from './types.js';
export { MemoryGateway, StarMap, MemoryBank, FishMemoryAdapter, builtinRetrieval, builtinConsolidator, encode, classify, decayWeight, retention, targetLayer, blur, LAYER_TTL, };
export type * from './types.js';
export type { T };
export interface MemorySystemOptions {
    /** 数据根目录（记忆库三层文件 + 星图落盘） */
    rootDir: string;
    /** 策略插槽：检索 / 巩固可替换 */
    retrieval?: T.RetrievalStrategy;
    consolidation?: T.ConsolidationStrategy;
}
export interface MemorySystem {
    gateway: MemoryGateway;
    /** 1. 写入候选 */
    write(req: T.WriteCandidateRequest): Promise<T.WriteCandidateResult>;
    /** 2. 检索请求（星图激活扩散，未命中降级 fish-memory） */
    recall(req: T.RecallRequest): Promise<T.RecallHit[]>;
    /** 3. 巩固请求（慢/离线循环调用） */
    consolidate(req?: T.ConsolidateRequest): Promise<T.ConsolidateResult>;
    /** 4. 衰减请求（艾宾浩斯降级，非删除） */
    decay(now?: number): Promise<T.DecayResult>;
    /** 持久化（通常在慢循环结束时调用一次） */
    flush(): Promise<void>;
}
/** 创建完整记忆系统：自动加载已有数据 */
export declare function createMemorySystem(opts: MemorySystemOptions): Promise<MemorySystem>;
