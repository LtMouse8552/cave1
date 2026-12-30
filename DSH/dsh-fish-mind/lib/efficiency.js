/**
 * 链路效率度量（对话输出 ↔ 上下文记忆 ↔ 记忆框架/星图 全链路）
 *
 * 采样点：
 *   · recall   —— 检索（星图扩散 + 排序，中枢闭环 ③）
 *   · write    —— 沉淀（编码 + 星图连边，闭环 ⑥）
 *   · compress —— 提示词压缩（dsh-fish-brain，9B token 效率）
 *   · distill  —— 记忆提炼（dsh-fish-brain，模型学习式编码）
 * 每个采样点保留最近 200 条，仪表盘 /api/stats 暴露 count/p50/p95。
 */

const WINDOW = 200;

export function createEfficiency() {
  const samples = new Map(); // name → number[]

  function record(name, ms) {
    let arr = samples.get(name);
    if (!arr) samples.set(name, (arr = []));
    arr.push(ms);
    if (arr.length > WINDOW) arr.shift();
  }

  function percentile(name, p) {
    const arr = (samples.get(name) ?? []).slice().sort((a, b) => a - b);
    if (!arr.length) return null;
    const idx = Math.min(arr.length - 1, Math.floor((arr.length * p) / 100));
    return Math.round(arr[idx] * 100) / 100;
  }

  /** 计时装饰器：测量 async fn 并记录 */
  function measure(name, fn) {
    return async (...args) => {
      const t0 = performance.now();
      try {
        return await fn(...args);
      } finally {
        record(name, performance.now() - t0);
      }
    };
  }

  function summary() {
    const out = {};
    for (const name of samples.keys()) {
      out[name] = { count: samples.get(name).length, p50: percentile(name, 50), p95: percentile(name, 95) };
    }
    return out;
  }

  return { record, measure, summary, percentile };
}
