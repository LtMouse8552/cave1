/**
 * 记忆框架 · 遗忘（艾宾浩斯降级，非物理删除）
 * 权重随时间衰减；低权重先降层（hot→warm→cold），冷存储内再低则模糊化。
 * importance / 情绪唤醒 / 访问频次提供保护系数。
 */
import type { MemoryRecord, MemoryLayer } from '../types.js';
/** 层级保留期（毫秒）：热 7 天，温 90 天，冷永久 */
export declare const LAYER_TTL: Record<Exclude<MemoryLayer, 'cold'>, number>;
/** 艾宾浩斯保留率：R = e^(-Δt / (τ × S))，S 为记忆强度（保护系数） */
export declare function retention(rec: MemoryRecord, now: number): number;
export declare function decayWeight(rec: MemoryRecord, now: number): number;
/** 根据创建时间与权重判断应处层级 */
export declare function targetLayer(rec: MemoryRecord, now: number): MemoryLayer;
/** 模糊化（要义式）：细节丢失、要义保留 —— 人脑忘的是细节，记得的是"有这么回事" */
export declare function blur(rec: MemoryRecord): MemoryRecord;
/**
 * 干扰性遗忘（拟人）：相似的记忆互相竞争——新记忆巩固时，旧的相似记忆被抑制
 * （记得了新的版本，就记不清旧的版本）。返回被抑制的记录 id 列表。
 */
export declare function interfere(records: MemoryRecord[], incoming: MemoryRecord, now?: number): string[];
