/**
 * 星图（Star Map · 突触与关联网络）
 * 节点：实体 / 事件 / 概念；边：时间 / 因果 / 实体 / 情绪共振。
 * 检索 = 种子定位 + 激活扩散（图游走），非关键词匹配。
 */
import type { StarNode, StarEdge, StarNodeType, StarEdgeType, EmotionTag } from '../types.js';
export interface SpreadResult {
    node: StarNode;
    activation: number;
    /** 从种子到该节点的 label 路径 */
    path: string[];
}
export interface StarMapPersistShape {
    nodes: StarNode[];
    edges: StarEdge[];
}
export declare class StarMap {
    private nodes;
    private edges;
    /** label → node id 索引 */
    private byLabel;
    /** 邻接索引：nodeId → 出入边列表（spread 从 O(V×E) 降为 O(V+deg)，脏时惰性重建） */
    private adj;
    private dirty;
    constructor(init?: StarMapPersistShape);
    load({ nodes, edges }: StarMapPersistShape): void;
    /** 邻接索引（脏时重建一次；之后每节点只摸自己的边） */
    private adjacency;
    export(): StarMapPersistShape;
    get isDirty(): boolean;
    ensureNode(label: string, type: StarNodeType): StarNode;
    /** 种子定位：label 与线索双向包含（"下雪"→"雪"，"主人"→"主人说…"事件节点） */
    findNodes(label: string): StarNode[];
    addEdge(from: string, to: string, type: StarEdgeType, strength: number): void;
    linkRecordToNode(nodeId: string, recordId: string): void;
    /** 写入时的自然连边：同实体的记忆间生成时间边；情绪相近生成共振边 */
    connectOnWrite(nodeIds: string[], emotion?: EmotionTag): void;
    /**
     * 激活扩散：从种子节点 BFS 游走，能量沿边衰减。
     * 情绪共振边在提供当前心情时获得加成（顺情绪边激活同类记忆）。
     */
    spread(seeds: StarNode[], opts: {
        minActivation: number;
        emotion?: Partial<EmotionTag>;
        maxHops?: number;
    }): Map<string, SpreadResult>;
}
