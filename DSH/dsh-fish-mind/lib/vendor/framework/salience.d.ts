/**
 * 记忆框架 · 显著性门控（拟人化记忆产生策略）
 *
 * 人脑不会把每句话都存进长期记忆：只有"新颖 / 情绪强烈 / 重要"的事才留痕，
 * 琐事要么不留、要么留个极淡的印子很快消失。
 *
 * 三因素显著性分（0~1）：
 *   · 新颖性 novelty —— 与星图/库中已有记忆的重复度：全新=1，重复=0（重复的内容改走归并）
 *   · 情绪强度 emotion —— |valence| 与 arousal 的合成
 *   · 重要度 importance —— 写入方自评
 *
 * 门控行为（不是硬删，是"淡痕"）：
 *   · salience ≥ 0.35：正常写入
 *   · 0.2 ≤ salience < 0.35：写入但初始权重打折（×0.4）——几天就自然淡忘
 *   · salience < 0.2：写入权重 ×0.1 ——留最淡的印子，一轮衰减后基本不可再忆
 *   · 重复内容：不产生新记录，改为强化已有记录（学习策略：重访即巩固）
 */
import type { MemoryRecord, EmotionTag } from '../types.js';
/** 与库中已有记录的最大 2-gram 重合率（0~1），用于新颖性 */
export declare function similarity2gram(a: string, b: string): number;
export declare function emotionIntensity(e?: EmotionTag): number;
/** 三因素显著性分 */
export declare function salienceScore(content: string, importance: number, emotion: EmotionTag | undefined, existing: MemoryRecord[]): {
    score: number;
    novelty: number;
    duplicateOf?: MemoryRecord;
};
/** 门控 → 初始权重系数 */
export declare function salienceWeightFactor(score: number): number;
