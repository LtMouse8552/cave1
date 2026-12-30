/**
 * 记忆框架 · 巩固（离线循环，情景 → 语义）
 * 内置策略：按叙事主题归纳同主题情景记忆，提炼为语义记忆，
 * 并生成星图边（实体边/因果边）。
 */
import type { MemoryRecord, ConsolidationStrategy } from '../types.js';
interface BuiltinConsolidation extends ConsolidationStrategy {
    /** 归纳出的语义记忆正文 */
    summarize(records: MemoryRecord[]): string;
}
export declare const builtinConsolidator: BuiltinConsolidation;
export {};
