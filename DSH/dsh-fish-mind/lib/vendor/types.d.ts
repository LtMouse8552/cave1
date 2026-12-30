/**
 * dsh-memory-framework 核心类型
 * 对应总架构"记忆系统"三件套的数据模型。
 */
/** 情绪标签：valence 效价(-1负面~1正面)，arousal 唤醒度(0~1) */
export interface EmotionTag {
    valence: number;
    arousal: number;
    /** 情绪词，如 心疼/开心/委屈 */
    label?: string;
}
/** 记忆五分类（工作记忆易失，不入库，此处只存长期四类） */
export type MemoryKind = 'episodic' | 'semantic' | 'emotional' | 'procedural';
/** 存储层级 */
export type MemoryLayer = 'hot' | 'warm' | 'cold';
/** 一条长期记忆记录（记忆库的最小单元） */
export interface MemoryRecord {
    id: string;
    kind: MemoryKind;
    /** 记忆正文；冷存储模糊化后为摘要 */
    content: string;
    /** 原始正文（模糊化前的备份，仅冷存储保留） */
    originalContent?: string;
    emotion?: EmotionTag;
    /** 关联实体名 */
    entities: string[];
    /** 0~1 重要度 */
    importance: number;
    /** 0~1 当前权重（随艾宾浩斯衰减，可被访问提升） */
    weight: number;
    /** 访问次数（检索命中+1，参与权重保护） */
    accessCount: number;
    source?: string;
    createdAt: number;
    lastAccessedAt: number;
    /** 语义记忆归属的叙事主题（巩固产物） */
    narrative?: string;
}
/** 节点类型：实体 / 事件 / 概念 */
export type StarNodeType = 'entity' | 'event' | 'concept';
/** 边类型：时间 / 因果 / 实体 / 情绪共振 */
export type StarEdgeType = 'temporal' | 'causal' | 'entity' | 'emotional';
export interface StarNode {
    id: string;
    type: StarNodeType;
    /** 节点标签（实体名/概念词/事件摘要） */
    label: string;
    /** 挂载的记忆记录 id（事件节点通常挂一条） */
    recordIds: string[];
    /** 节点基础激活度（权重） */
    baseActivation: number;
    createdAt: number;
}
export interface StarEdge {
    from: string;
    to: string;
    type: StarEdgeType;
    /** 0~1 关联强度 */
    strength: number;
    createdAt: number;
}
export interface WriteCandidateRequest {
    content: string;
    kind: MemoryKind;
    emotion?: EmotionTag;
    entities: string[];
    importance: number;
    source?: string;
    occurredAt?: number;
}
export interface WriteCandidateResult {
    id: string;
    layer: MemoryLayer;
    starmapNodeIds: string[];
}
export interface RecallRequest {
    cues: string[];
    emotion?: Partial<EmotionTag>;
    limit?: number;
    minActivation?: number;
}
/** 一条检索命中：记录 + 激活度 + 激活扩散路径 */
export interface RecallHit {
    record: MemoryRecord;
    activation: number;
    /** 扩散路径：节点 label 序列（如 ['雪'(concept) → 打雪仗(event)]） */
    path: string[];
    source: 'memory-framework' | 'fish-memory';
}
export interface ConsolidateRequest {
    since?: number;
}
export interface ConsolidateResult {
    promoted: number;
    semanticCreated: number;
    edgesAdded: number;
}
export interface DecayResult {
    demoted: number;
    blurred: number;
    archived: number;
}
/** 检索策略插槽：输入星图+库，返回按激活度排序的命中 */
export interface RetrievalStrategy {
    name: string;
    recall(req: RecallRequest, map: StarMapLike, bank: BankLike): RecallHit[];
}
/** 巩固策略插槽 */
export interface ConsolidationStrategy {
    name: string;
    consolidate(records: MemoryRecord[]): {
        semantic: {
            content: string;
            entities: string[];
            sourceRecordIds: string[];
        }[];
        edges: {
            fromLabel: string;
            toLabel: string;
            type: StarEdgeType;
            strength: number;
        }[];
    };
}
/** 网关对星图/库所需的最小接口（避免策略依赖具体实现） */
export interface StarMapLike {
    findNodes(label: string): StarNode[];
    spread(seeds: StarNode[], opts: {
        minActivation: number;
        emotion?: Partial<EmotionTag>;
    }): Map<string, {
        node: StarNode;
        activation: number;
        path: string[];
    }>;
    linkRecordToNode(nodeId: string, recordId: string): void;
    ensureNode(label: string, type: StarNodeType): StarNode;
    addEdge(from: string, to: string, type: StarEdgeType, strength: number): void;
}
export interface BankLike {
    put(record: MemoryRecord): void;
    all(): MemoryRecord[];
    get(id: string): MemoryRecord | undefined;
}
