/**
 * 记忆框架 · 编码（海马体输入端）
 * 写入候选 → 补全标签（时间/情绪/主角/重要度）→ 初始权重 → 生成记录。
 */
import type { MemoryRecord, MemoryKind, EmotionTag, WriteCandidateRequest } from '../types.js';
export declare function newId(prefix: string): string;
/**
 * 编码：将写入候选补全为完整记忆记录。
 * 初始权重 = 重要度 × 情绪唤醒加成（高唤醒记得更牢）。
 */
export declare function encode(req: WriteCandidateRequest, now?: number): MemoryRecord;
export declare function clamp01(n: number): number;
/** 判断记忆分类：带强情绪的情景记忆自动升级为情绪记忆 */
export declare function classify(content: string, emotion?: EmotionTag): MemoryKind;
