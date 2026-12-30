/**
 * 记忆网关 · 内置检索策略
 * 星图激活扩散 → 取回节点挂载记忆 → 按激活度 × 权重排序。
 * 可被自定义 RetrievalStrategy 插槽替换（协议见 docs/GATEWAY-PROTOCOL.md）。
 */
import type { RetrievalStrategy } from '../types.js';
export declare const builtinRetrieval: RetrievalStrategy;
