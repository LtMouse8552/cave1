/**
 * 记忆网关（Memory Gateway · 交互协议实现）
 * 中枢唯一记忆出入口：写入候选 / 检索 / 巩固 / 衰减 四类标准请求。
 * 检索未命中时降级调用 fish-memory 后备（结果自动补录进新系统）。
 * 人格核心命名空间仅自我模型可写（对齐 L4 权限边界）。
 */
import type { WriteCandidateRequest, WriteCandidateResult, RecallRequest, RecallHit, ConsolidateRequest, ConsolidateResult, DecayResult, RetrievalStrategy, ConsolidationStrategy } from '../types.js';
import { StarMap } from '../starmap/StarMap.js';
import { MemoryBank } from '../bank/MemoryBank.js';
import { FishMemoryAdapter } from './FishMemoryAdapter.js';
export interface MemoryGatewayOptions {
    rootDir: string;
    retrieval?: RetrievalStrategy;
    consolidation?: ConsolidationStrategy;
    fishMemory?: FishMemoryAdapter;
}
export declare class MemoryGateway {
    readonly starmap: StarMap;
    readonly bank: MemoryBank;
    private retrieval;
    private consolidation;
    private fish;
    constructor(opts: MemoryGatewayOptions);
    /** 启动加载（记忆库 + 星图持久化文件） */
    load(starmapFile?: string): Promise<void>;
    /** 持久化（记忆库 + 星图） */
    save(starmapFile?: string): Promise<void>;
    write(req: WriteCandidateRequest, caller?: string): Promise<WriteCandidateResult>;
    recall(req: RecallRequest): Promise<RecallHit[]>;
    consolidate(req?: ConsolidateRequest): Promise<ConsolidateResult>;
    decay(now?: number): Promise<DecayResult>;
    private layerOf;
}
