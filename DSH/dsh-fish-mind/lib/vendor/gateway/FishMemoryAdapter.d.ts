import type { RecallRequest, RecallHit } from '../types.js';
export interface FishMemoryAdapterShape {
    query(req: RecallRequest): Promise<RecallHit[]>;
    available(): Promise<boolean>;
}
export declare class FishMemoryAdapter implements FishMemoryAdapterShape {
    private config;
    constructor(config?: {
        dataDir?: string;
    });
    /** dataDir 缺省：本机 DSH_HOME 指向 D:\LtFish\.dsh，其余环境回退 ~/.dsh */
    private get dataDir();
    available(): Promise<boolean>;
    query(req: RecallRequest): Promise<RecallHit[]>;
}
