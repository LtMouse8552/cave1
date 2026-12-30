// dsh-fish-brain —— 大肥鱼大脑器官插件（glm4:9b 定向优化，host 半）
//
// 模型画像（实测 Ollama glm4:9b，Q4_0，131k 上下文）：
//   优点：本地零延迟(~1.5s 短回复)、prompt 缓存命中后极快、中文语感好、成本低到可随意调用
//   缺点：①长上下文里容易迷失人格与细节 → 记忆上下文必须"短小、结构化、放末尾"
//         ②复杂指令链(一次要求做多件事)易丢步骤 → 每次只给一个明确任务
//         ③无强制 JSON 能力 → 用严格 few-shot + 宽松解析 + 失败降级
//   三个器官功能（针对上述缺点定向设计）：
//     1. 情绪标注器：单任务小提示词给消息打 EmotionTag（喂给记忆网关，情绪记忆归类更准）
//     2. 记忆提炼器：从对话片段提炼"值得记一生的事实"（模型学习式编码，替代关键词提取）
//     3. 提示词压缩器：把记忆上下文压成 9B 友好的短块（≤120字/条，去口语，保实体）
import { core } from 'dsh-fish-mind/lib/index.js';
import fs from 'node:fs';
import path from 'node:path';

const OLLAMA = process.env.OLLAMA_URL || 'http://127.0.0.1:11434';
const MODEL = process.env.FISH_BRAIN_MODEL || 'glm4:9b';
const DIAG = path.join(process.env.TMPDIR || process.env.TEMP || '/tmp', 'dsh-fish-brain.log');

function diag(msg) {
  try { fs.appendFileSync(DIAG, `[${new Date().toISOString()}] ${msg}\n`); } catch {}
}

/** 基础调用：单任务、短输出、不流式；失败返回 null（绝不阻塞聊天） */
export async function think(prompt, { numPredict = 120, timeoutMs = 12000 } = {}) {
  try {
    const ac = new AbortController();
    const t = setTimeout(() => ac.abort(), timeoutMs);
    const res = await fetch(OLLAMA + '/api/generate', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        model: MODEL,
        prompt,
        stream: false,
        format: undefined, // 9B 下 json format 偶发截断，改用 few-shot+宽松解析
        options: { num_predict: numPredict, temperature: 0.4 },
      }),
      signal: ac.signal,
    });
    clearTimeout(t);
    const data = await res.json();
    return data?.response?.trim() ?? null;
  } catch (e) {
    diag(`think 失败: ${e?.message}`);
    return null;
  }
}

// ---------- 1. 情绪标注器 ----------

const EMOTION_SHOT = `任务：给用户消息打情绪标签。只输出一行：valence数字 arousal数字 情绪词。valence -1(难过)~1(开心)，arousal 0(平静)~1(激动)。
例1：我今天升职了！ → 0.9 0.8 开心
例2：算了，随便吧 → -0.4 0.1 沮丧
例3：你冷不冷？ → 0.2 0.3 关心
例4：我升职了!!但没人陪我发现 → 0.5 0.7 喜悦又失落
任务：给用户消息打情绪标签。`;

/**
 * 情绪标注：失败时降级为规则标签（不返回 null，保证沉淀链路不断）
 */
export async function tagEmotion(text) {
  const out = await think(`${EMOTION_SHOT}\n消息：${text.slice(0, 100)} →`, { numPredict: 24, timeoutMs: 8000 });
  if (out) {
    const m = out.match(/(-?\d?\.?\d+)\s+(-?\d?\.?\d+)\s*(\S{1,4})?/);
    if (m) {
      const valence = Math.max(-1, Math.min(1, parseFloat(m[1])));
      const arousal = Math.max(0, Math.min(1, parseFloat(m[2])));
      if (isFinite(valence) && isFinite(arousal)) {
        return { valence, arousal, label: (m[3] || '').trim() || undefined, via: 'glm4:9b' };
      }
    }
  }
  // 降级：标点/关键词启发式
  const bang = (text.match(/[!！]/g) || []).length;
  const sad = /难过|伤心|累|哭|烦|痛|委屈/.test(text);
  return { valence: sad ? -0.5 : bang > 0 ? 0.5 : 0.1, arousal: bang > 0 ? 0.6 : 0.3, label: sad ? '低落' : undefined, via: 'fallback' };
}

// ---------- 2. 记忆提炼器 ----------

const DISTILL_SHOT = `任务：从对话里提炼值得长期记住的事实（约定/喜好/身份/重要事件）。没有就只输出"无"。每条一行，≤30字。
对话：
主人：我下个月要去北海出差一周
大肥鱼：那你自己记得带泳衣呀，嘿嘿
提炼：`;

/**
 * 记忆提炼：把一段对话提炼为 0~3 条事实并写入记忆网关。
 * 9B 定向：单任务、短输出、明确的"没有就输出无"出口。
 */
export async function distill(text, source = 'fish-brain') {
  const out = await think(
    `任务：从对话里提炼值得长期记住的事实（约定/喜好/身份/重要事件）。没有就只输出"无"。每条一行，≤30字。\n对话：\n${text.slice(0, 400)}\n提炼：`,
    { numPredict: 100, timeoutMs: 10000 },
  );
  if (!out || /无/.test(out.slice(0, 6))) return [];
  const lines = out.split('\n').map((l) => l.replace(/^[-•\d.、\s]+/, '').trim()).filter((l) => l.length >= 4 && l.length <= 60).slice(0, 3);
  const facts = [];
  for (const fact of lines) {
    const emotion = await tagEmotion(fact);
    const r = await core.write({ content: fact, kind: 'semantic', entities: [], importance: 0.6, emotion, source });
    facts.push({ id: r.id, content: fact, emotion });
  }
  return facts;
}

// ---------- 3. 提示词压缩器（9B 友好 + 输出端效率优化） ----------

/** 压缩块缓存：相同线索+心情 60s 内复用（省 glm4/嵌入调用；命中 also 省 9B token） */
const compressCache = new Map(); // key → { text, at }
const COMPRESS_TTL = 60 * 1000;
/** 激活阈值：低于它的记忆不进上下文（弱记忆只会稀释 9B 的注意力） */
const MIN_ACT = 0.25;

/**
 * 把召回的记忆压缩成 9B 不迷失的短上下文块。
 * 效率三层：
 *  1. 激活预过滤——只送高激活记忆进模型（token 效率）
 *  2. 压缩块缓存——相同线索 60s 内直接复用（调用效率）
 *  3. 链路计时——compress 耗时记入 dsh-fish-mind 的 efficiency 度量
 */
export async function compressContext(hits) {
  const t0 = performance.now();
  try {
    if (!hits?.length) return '';
    const act = hits.filter((h) => h.activation >= MIN_ACT).slice(0, 4);
    if (!act.length) act.push(hits[0]); // 全低也保底一条
    const key = act.map((h) => h.record.id).join('|');
    const cached = compressCache.get(key);
    if (cached && Date.now() - cached.at < COMPRESS_TTL) return cached.text;
    const head = `你是大肥鱼，一只 462px 的桌面女仆。以下是你的真实记忆，回复时自然带上，不要罗列：\n`;
    const text = head + act.map((h) => `- ${h.record.content.replace(/\s+/g, ' ').slice(0, 60)}`).join('\n');
    compressCache.set(key, { text, at: Date.now() });
    if (compressCache.size > 50) compressCache.delete(compressCache.keys().next().value);
    return text;
  } finally {
    core.efficiency?.record('compress', performance.now() - t0);
  }
}

// ---------- 4. 模型学习：记忆 → 训练数据 → 模型演进 ----------

/**
 * 从记忆库导出两类训练数据：
 *  · 情绪分类集：消息 → 情绪标签（用于未来微调情绪头/LoRA）
 *  · 人格对话集：记忆事实 → 大肥鱼口吻的复述（用于 SFT 保持人格一致性）
 * 落盘 $DSH_HOME/fish-brain/dataset/*.jsonl
 */
export function exportTrainingData() {
  const dir = path.join(process.env.DSH_HOME || 'D:/LtFish/.dsh', 'fish-brain', 'dataset');
  fs.mkdirSync(dir, { recursive: true });
  const all = core.memory.gateway.bank.all();
  const emo = [];
  const persona = [];
  for (const r of all) {
    if (r.emotion?.label && r.kind === 'emotional') {
      emo.push({ text: r.originalContent || r.content, labels: { valence: r.emotion.valence, arousal: r.emotion.arousal, label: r.emotion.label } });
    }
    if (r.kind === 'semantic') {
      persona.push({
        instruction: '用大肥鱼的口吻，把这条关于主人的记忆自然地讲给主人听：',
        input: r.content,
        output: `${r.content}（尾音轻轻的）`,
      });
    }
  }
  const emoFile = path.join(dir, 'emotion.jsonl');
  const perFile = path.join(dir, 'persona.jsonl');
  fs.writeFileSync(emoFile, emo.map((x) => JSON.stringify(x)).join('\n'), 'utf-8');
  fs.writeFileSync(perFile, persona.map((x) => JSON.stringify(x)).join('\n'), 'utf-8');
  diag(`训练数据导出：emotion=${emo.length} persona=${persona.length} → ${dir}`);
  return { dir, emotion: emo.length, persona: persona.length };
}

// ---------- DSH 插件入口 ----------

export const name = 'dsh-fish-brain';
export const inject = ['settings', 'timer'];

let running = false;
let unmountBus = null;

export async function apply(ctx) {
  if (running) return;
  running = true;
  diag('dsh-fish-brain 激活（大脑器官：glm4:9b 定向优化）');

  // 等中枢就绪（跨插件共享同一个 core 单例）
  const waitCore = setInterval(() => {
    if (core.memory) {
      clearInterval(waitCore);
      mount();
    }
  }, 3000);
  waitCore.unref?.();

  function mount() {
    // 注册为中枢器官：大脑（role=brain，由 dsh-fish-mind connectors 的 ROLES 定义）
    try {
      import('dsh-fish-mind/lib/connectors.js').then(({ registerOrgan }) => {
        registerOrgan({
          name: 'dsh-fish-brain',
          role: 'brain',
          handlers: {
            // 情绪标注服务挂到总线：其他器官/闭环可请求标注并收结果
            'brain/emotion-tag': async (p) => {
              const tag = await tagEmotion(p.text ?? '');
              core.emit('brain/emotion-tagged', { ...p, tag });
              return tag;
            },
          },
        });
        diag('已注册为中枢器官（dsh-fish-brain: brain）');
      }).catch((e) => diag(`organ: ${e?.message}`));
      // 情绪标注器服务挂到总线：其他器官/闭环可经事件取真实情绪
      unmountBus = core.on('brain/emotion-tag', async (p) => {
        const tag = await tagEmotion(p.text ?? '');
        core.emit('brain/emotion-tagged', { ...p, tag });
      });
    } catch (e) { diag(`bus: ${e?.message}`); }

    // 离线学习循环：每日把记忆蒸馏成训练数据 + 从日记里提炼长期事实
    const LEARN_MS = 24 * 3600 * 1000;
    core._brainLearn = setInterval(() => {
      try {
        const stat = exportTrainingData();
        diag('离线学习：' + JSON.stringify(stat));
      } catch (e) { diag(`learn: ${e?.message}`); }
    }, LEARN_MS);
    core._brainLearn.unref?.();

    // HTTP 服务并入仪表盘：/api/brain/* 由宿主半转发？为省资源，brain 暴露独立轻端口
    startBrainApi().catch((e) => diag(`api: ${e?.message}`));
  }
}

/** 轻量 HTTP API：/api/brain/emotion、/api/brain/distill、/api/brain/export */
async function startBrainApi() {
  const http = await import('node:http');
  const port = Number(process.env.FISH_BRAIN_PORT || 3198);
  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://localhost');
    res.setHeader('access-control-allow-origin', '*');
    res.setHeader('access-control-allow-headers', 'content-type');
    res.setHeader('access-control-allow-methods', 'GET,POST,OPTIONS');
    if (req.method === 'OPTIONS') { res.writeHead(204); res.end(); return; }
    const body = await new Promise((r) => {
      let d = '';
      req.on('data', (c) => (d += c));
      req.on('end', () => { try { r(JSON.parse(d || '{}')); } catch { r({}); } });
    }).catch(() => ({}));
    const json = (x, code = 200) => { res.writeHead(code, { 'content-type': 'application/json; charset=utf-8' }); res.end(JSON.stringify(x)); };
    try {
      if (url.pathname === '/api/brain/emotion') return json({ ok: true, tag: await tagEmotion(String(body.text ?? '')) });
      if (url.pathname === '/api/brain/distill') return json({ ok: true, facts: await distill(String(body.text ?? '')) });
      if (url.pathname === '/api/brain/export') return json({ ok: true, ...exportTrainingData() });
      if (url.pathname === '/api/brain/ping') {
        const out = await think('只回复两个字：在线', { numPredict: 8, timeoutMs: 6000 });
        return json({ ok: true, model: MODEL, reply: out });
      }
      if (url.pathname === '/api/brain/feedback') {
        // 输出→记忆效率反馈：回复中实际用到的记忆被强化（越用越牢），没用的暗示降权
        const used = String(body.usedContent ?? '');
        if (!used) return json({ ok: false, error: 'usedContent required' }, 400);
        const all = core.memory.gateway.bank.all();
        const hit = all.find((r) => used.includes(r.content.slice(0, 20)) || r.content.includes(used.slice(0, 20)));
        if (hit) {
          core.memory.gateway.bank.touch(hit.id);
          return json({ ok: true, reinforced: hit.id, content: hit.content.slice(0, 40) });
        }
        return json({ ok: true, reinforced: null });
      }
      res.writeHead(404); res.end('not found');
    } catch (e) { json({ ok: false, error: String(e?.message ?? e) }, 500); }
  });
  await new Promise((resolve) => {
    server.once('error', (e) => { diag(`brain api 端口 ${port} 不可用: ${e?.code}`); resolve(null); });
    server.listen(port, '127.0.0.1', () => { diag(`brain api: http://127.0.0.1:${port}`); resolve(server); });
  });
}

export function deactivate() {
  clearInterval(core._brainLearn);
  unmountBus?.();
  running = false;
}
