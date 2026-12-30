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
export { MemoryGateway, StarMap, MemoryBank, FishMemoryAdapter, builtinRetrieval, builtinConsolidator, encode, classify, decayWeight, retention, targetLayer, blur, LAYER_TTL, };
/** 创建完整记忆系统：自动加载已有数据 */
export async function createMemorySystem(opts) {
    const gateway = new MemoryGateway({
        rootDir: opts.rootDir,
        retrieval: opts.retrieval,
        consolidation: opts.consolidation,
    });
    const starmapFile = `${opts.rootDir}/starmap.json`;
    await gateway.load(starmapFile);
    return {
        gateway,
        write: (req) => gateway.write(req),
        recall: (req) => gateway.recall(req),
        consolidate: (req) => gateway.consolidate(req),
        decay: (now) => gateway.decay(now),
        flush: () => gateway.save(starmapFile),
    };
}
//# sourceMappingURL=index.js.map