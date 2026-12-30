// dsh-fish-mind —— 记忆系统中枢接入插件（host 半）
//
// 职责（对应"数字中枢"架构）：
//   1. 快/慢/离线循环：慢循环定期 decay+flush；离线循环每日 consolidate+decay+flush
//   2. LLM 记忆工具：memory-recall / memory-remember（defineTool 可用时注册，LLM 可直接调用）
//   3. 联通层（CognitiveCore 单例）：任何插件可 import 本模块拿到统一的记忆总线入口，
//      禁止绕过网关直接读写存储
//   4. 仪表盘 + 星图可视化：HTTP :3199（GET / 页面，GET /api/stats、/api/starmap）
import http from 'node:http';
import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';
import { createMemorySystem } from './vendor/index.js';
import { dashboardHtml } from './dashboard.js';
import { createEfficiency } from './efficiency.js';

const DIAG = path.join(os.tmpdir(), 'dsh-fish-mind.log');
function diag(msg) {
  try { fs.appendFileSync(DIAG, `[${new Date().toISOString()}] ${msg}\n`); } catch {}
}

// ---------- 联通层：全局唯一记忆总线（任何插件从这里进，不许碰存储） ----------
class CognitiveCore {
  constructor() {
    this.memory = null;
    this.stats = { recallCalls: 0, writeCalls: 0, lastConsolidate: null, lastDecay: null, startedAt: Date.now() };
    this.listeners = new Map(); // 事件名 → Set<fn>：插件间事件总线
    // 链路效率度量：recall/write（compress/distill 由 dsh-fish-brain 经 core.efficiency 记录）
    this.efficiency = createEfficiency();
    this._mRecall = this.efficiency.measure('recall', (req) => this.memory.recall(req));
    this._mWrite = this.efficiency.measure('write', (req) => this.memory.write(req));
  }
  on(event, fn) {
    if (!this.listeners.has(event)) this.listeners.set(event, new Set());
    this.listeners.get(event).add(fn);
    return () => this.listeners.get(event)?.delete(fn);
  }
  emit(event, payload) {
    // 收集监听器返回值（同步查询类事件如 mood/query 依赖返回结果；最后一个非 undefined 生效）
    let result;
    for (const fn of this.listeners.get(event) ?? []) {
      try {
        const r = fn(payload);
        if (r !== undefined) result = r;
      } catch (e) { diag(`listener ${event} error: ${e?.message}`); }
    }
    return result;
  }
  async init(rootDir) {
    this.memory = await createMemorySystem({ rootDir });
    return this;
  }
  /** 运行闭环 ③：感知 → 记忆激活（星图扩散，未命中降级 fish-memory）—— 带链路计时 */
  async recall(req, source = 'core') {
    this.stats.recallCalls++;
    const hits = await this._mRecall(req);
    this.emit('memory/recalled', { req, hits, source });
    return hits;
  }
  /** 运行闭环 ⑥：沉淀 → 写入候选（情绪标签自动补全）—— 带链路计时 */
  async write(req, source = 'core') {
    this.stats.writeCalls++;
    const result = await this._mWrite({ ...req, source });
    this.emit('memory/written', { ...result, source });
    return result;
  }
  /** 运行闭环 ⑦：离线反思 */
  async reflect() {
    const consolidate = await this.memory.consolidate();
    const decay = await this.memory.decay();
    await this.memory.flush();
    this.stats.lastConsolidate = Date.now();
    this.stats.lastDecay = Date.now();
    this.emit('memory/reflected', { consolidate, decay });
    return { consolidate, decay };
  }
  /** 慢循环：衰减 + 落盘 + 情绪共振主动关心（不巩固） */
  async slowTick() {
    const decay = await this.memory.decay();
    await this.memory.flush();
    this.stats.lastDecay = Date.now();
    const concern = this.checkConcern();
    return { decay, concern };
  }

  /**
   * 情绪共振主动关心（架构第六部分）：
   * 近期负面情绪记忆权重偏高时，广播 core/concern —— 表达器官可主动向主人表达关心。
   * 判定：近 48h 内 valence ≤ -0.4 的记忆 ≥2 条，或单条情绪记忆权重 ≥0.7 且负面。
   */
  checkConcern(now = Date.now()) {
    const negative = this.memory.gateway.bank
      .all()
      .filter((r) => r.kind === 'emotional' && r.emotion && r.emotion.valence <= -0.4 && now - r.createdAt < 48 * 3600 * 1000)
      .sort((a, b) => b.weight - a.weight);
    const triggered = negative.length >= 2 || (negative[0] && negative[0].weight >= 0.7);
    if (triggered) {
      const payload = {
        reason: negative.length >= 2 ? '持续低落' : '强烈负面',
        memories: negative.slice(0, 3).map((r) => ({ content: r.content, valence: r.emotion.valence, weight: r.weight })),
      };
      this.emit('core/concern', payload);
      this.stats.lastConcern = now;
      return payload;
    }
    return null;
  }

  /** 醒来机制：人格从记忆里连续恢复 —— 读近期人生片段，广播醒来事件（身体插件据此打招呼） */
  async wake() {
    const now = Date.now();
    const all = this.memory.gateway.bank.all();
    const recent = all
      .filter((r) => r.kind !== 'semantic' && now - r.createdAt < 72 * 3600 * 1000)
      .sort((a, b) => b.createdAt - a.createdAt)
      .slice(0, 5)
      .map((r) => ({ content: r.content, at: r.createdAt, emotion: r.emotion?.label }));
    const identity = all.filter((r) => r.kind === 'semantic').slice(-3).map((r) => r.content);
    const gapHours = this.stats.lastReflectAt ? (now - this.stats.lastReflectAt) / 3600000 : null;
    const wake = { recent, identity, sleptHours: gapHours, wokeAt: now };
    this.stats.wokeAt = now;
    this.emit('memory/woke', wake);
    return wake;
  }

  /** 离线反思加强版：巩固 + 衰减 + 当日第一人称日记 + 人生存档 */
  async reflect() {
    const consolidate = await this.memory.consolidate();
    const decay = await this.memory.decay();
    const diary = await this.writeDiary();
    await this.memory.flush();
    await this.snapshotLife();
    this.stats.lastReflectAt = Date.now();
    this.stats.lastConsolidate = this.stats.lastReflectAt;
    this.stats.lastDecay = this.stats.lastReflectAt;
    this.emit('memory/reflected', { consolidate, decay, diary });
    return { consolidate, decay, diary };
  }

  /** 日记：把今天的经历写成第一人称叙事，存为语义记忆（她知道"我今天经历了什么"） */
  async writeDiary(now = Date.now()) {
    const dayStart = new Date(now); dayStart.setHours(0, 0, 0, 0);
    const today = core.memory.gateway.bank.all()
      .filter((r) => (r.kind === 'episodic' || r.kind === 'emotional') && r.createdAt >= dayStart.getTime());
    if (today.length < 2) return null; // 今天经历太少，不值得写日记
    const pieces = today.slice(0, 8).map((r) => r.content.replace(/\s+/g, ' ').slice(0, 40));
    const emotionWords = [...new Set(today.map((r) => r.emotion?.label).filter(Boolean))];
    const mood = emotionWords.length ? `今天的心情有：${emotionWords.join('、')}。` : '';
    const content = `【日记 ${new Date(now).toISOString().slice(0, 10)}】今天经历了 ${today.length} 件事。${mood}记得的有：${pieces.join('；')}。`;
    const r = await this.memory.write({
      content, kind: 'semantic', entities: ['日记'],
      importance: 0.75, source: 'diary', occurredAt: now,
    });
    return { id: r.id, content, from: today.length };
  }

  /** 人生存档：每日快照记忆库三层文件 + 星图到 snapshots/<日期>/（防丢失，人生可回溯） */
  async snapshotLife(now = Date.now()) {
    const dshHome = process.env.DSH_HOME || 'D:/LtFish/.dsh';
    const memDir = path.join(dshHome, 'memory');
    const snapDir = path.join(dshHome, 'memory-snapshots', new Date(now).toISOString().slice(0, 10));
    try {
      fs.mkdirSync(snapDir, { recursive: true });
      for (const f of ['hot.json', 'warm.json', 'cold.json', 'starmap.json']) {
        const src = path.join(memDir, f);
        if (fs.existsSync(src)) fs.copyFileSync(src, path.join(snapDir, f));
      }
      // 只留最近 30 份快照
      const snaps = fs.readdirSync(path.join(dshHome, 'memory-snapshots')).sort();
      while (snaps.length > 30) {
        fs.rmSync(path.join(dshHome, 'memory-snapshots', snaps.shift()), { recursive: true, force: true });
      }
      this.stats.lastSnapshot = now;
      return snapDir;
    } catch (e) {
      diag(`snapshotLife: ${e?.message}`);
      return null;
    }
  }
}

// 全局单例：跨插件共享同一份记忆系统与事件总线
const g = globalThis;
export const core = g.__dshMemoryCore ?? (g.__dshMemoryCore = new CognitiveCore());

/** QQ 消息闭环的安全驱动：失败只记日志，绝不阻塞聊天链路 */
async function runClosedLoopSafe({ text, source }) {
  try {
    const { runClosedLoop } = await import('./connectors.js');
    const out = await runClosedLoop({ text: String(text ?? ''), source: source ?? 'qq' });
    diag(`qq 闭环：召回 ${out.hits.length} 条，写入 ${out.write?.id ?? '-'}`);
    return out;
  } catch (e) {
    diag(`qq 闭环失败: ${e?.message}`);
    return { hits: [], write: null, context: null };
  }
}

// ---------- 聊天会话接入记忆（web/QQ 通用，挂载方式对齐 dsh-fish-memory） ----------

const mountedSessions = new Map(); // sid → { agent, offs: [] }

/**
 * 会话扫描与挂载：
 *  · 注入：systemPrompt.context() 按轮注入召回的记忆（interpolate:false 防模板炸裂，
 *    order:900 排在沙箱/审批之后；context 是追加消息，不破坏系统提示词缓存）
 *  · 捕获：'agent/inbox/inserted' 记最后一条用户消息（recall 线索 + 沉淀正文）
 *  · 沉淀：'agent/turn-stopping'（本轮结束）把用户消息写入候选
 * agent 实例可能被宿主重建——定期重扫，实例换了就卸旧挂新。
 */
function mountSessions(ctx) {
  const dshHome = process.env.DSH_HOME || 'D:/LtFish/.dsh';
  const sessionsRoot = path.join(dshHome, 'sessions');

  function listSessionIds() {
    const ids = [];
    try {
      for (const ws of fs.readdirSync(sessionsRoot)) {
        for (const sid of fs.readdirSync(path.join(sessionsRoot, ws))) {
          if (fs.statSync(path.join(sessionsRoot, ws, sid)).isDirectory()) ids.push(sid);
        }
      }
    } catch {}
    return ids;
  }

  function agentOf(sid) {
    try {
      const s = ctx.sessions?.get?.(sid) ?? (ctx.sessions?.[sid] ?? null);
      const a = s?.agent ?? s;
      if (a?.ctx && typeof a.ctx.on === 'function') return a;
    } catch {}
    return null;
  }

  function mountFor(agent, sid) {
    const offs = [];
    let lastUserText = '';
    let recallSnapshot = ''; // 注入文本缓存：text() 同步读取
    // 学习策略（拟人）：会话缓冲 —— 消息先进"工作记忆"缓冲，不即时落盘；
    // 攒够 5 条或静默 2.5 分钟后批量评估写入（显著性门控会滤掉琐事、归并重复），
    // 即时注入仍用每轮预召回，不受缓冲影响。
    const buffer = [];
    let flushTimer = null;

    function flush() {
      if (flushTimer) { clearTimeout(flushTimer); flushTimer = null; }
      if (!buffer.length) return;
      const batch = buffer.splice(0, buffer.length);
      const merged = batch.join('；').slice(0, 400);
      core.write({
        content: merged,
        kind: 'episodic',
        entities: [],
        importance: batch.length >= 3 ? 0.4 : 0.3,
      }, 'session-buffer:' + sid.slice(0, 12)).catch((e) => diag(`会话缓冲写入失败: ${e?.message}`));
    }

    function bufferMsg(text) {
      buffer.push(String(text).slice(0, 120));
      if (buffer.length >= 5) return flush();
      if (flushTimer) clearTimeout(flushTimer);
      flushTimer = setTimeout(flush, 2.5 * 60 * 1000);
      flushTimer.unref?.();
    }

    // 捕获最后一条用户消息 + 异步预召回（text() 是同步的，只能读缓存）
    offs.push(agent.ctx.on('agent/inbox/inserted', (payload) => {
      try {
        const msg = payload?.message ?? payload;
        const text = typeof msg === 'string' ? msg : (msg?.text ?? msg?.content ?? '');
        if (!text) return;
        lastUserText = String(text).slice(0, 500);
        import('./connectors.js')
          .then(({ extractCues }) => core.recall({ cues: extractCues(lastUserText), limit: 4 }, 'session:' + sid.slice(0, 12)))
          .then((hits) => {
            recallSnapshot = hits.length
              ? '【想起来的事】\n' + hits.map((h) => `- ${h.record.content}（${h.record.kind}）`).join('\n')
              : '';
          })
          .catch(() => {});
      } catch {}
    }));

    // 每轮注入：有召回才注入（内容没变时宿主不会追加，缓存不受影响）
    offs.push(agent.ctx.systemPrompt?.context?.({
      name: 'memory-core-recall',
      order: 900,
      interpolate: false,
      text: () => recallSnapshot,
    }));

    // 沉淀（学习策略）：本轮结束 → 进缓冲（攒批/静默后经显著性门控批量写入）
    offs.push(agent.ctx.on('agent/turn-stopping', () => {
      if (!lastUserText || lastUserText.length < 4) return;
      const text = lastUserText;
      lastUserText = ''; // 一轮只缓冲一次
      bufferMsg(text);
    }));

    return offs;
  }

  function unmount(entry) {
    for (const off of entry.offs) {
      try { off(); } catch {}
    }
  }

  function rescan() {
    for (const sid of listSessionIds()) {
      const agent = agentOf(sid);
      if (!agent) continue;
      const held = mountedSessions.get(sid);
      if (held && held.agent === agent) continue; // 同一实例已挂
      if (held) { unmount(held); mountedSessions.delete(sid); }
      try {
        const offs = mountFor(agent, sid);
        mountedSessions.set(sid, { agent, offs });
        diag(`会话 ${sid.slice(0, 18)}… 已接入记忆（注入+沉淀）`);
      } catch (e) {
        diag(`会话 ${sid.slice(0, 18)}… 挂载失败: ${e?.message}`);
      }
    }
  }

  rescan();
  core._sessionScan = setInterval(rescan, 10 * 1000);
  core._sessionScan.unref?.();
}

// ---------- LLM 记忆工具（defineTool 探测式加载） ----------
async function loadDefineTool() {
  const candidates = ['@deepseek-ai/dsh-tools'];
  const dshHome = process.env.DSH_HOME || path.join(os.homedir(), '.dsh');
  for (const prof of ['desktop', 'web']) {
    candidates.push(path.join(dshHome, 'profiles', prof, 'node_modules', '@deepseek-ai', 'dsh-tools', 'lib', 'index.js'));
  }
  for (const c of candidates) {
    try {
      const mod = await import(c);
      if (typeof mod.defineTool === 'function') return mod.defineTool;
    } catch {}
  }
  return null;
}

function registerTools(ctx) {
  return loadDefineTool().then((defineTool) => {
    if (!defineTool || !ctx.tools || typeof ctx.tools.register !== 'function') {
      diag('defineTool/ctx.tools 不可用：LLM 记忆工具未注册（仪表盘与循环不受影响）');
      return false;
    }
    const offs = [];
    offs.push(ctx.tools.register(defineTool({
      name: 'memory-recall',
      description: '回忆长期记忆。基于星图激活扩散检索（不只是关键词）：给线索词（人/事/物/概念），返回最相关的几条记忆和激活路径。',
      parameters: {
        cues: { type: 'array', items: { type: 'string' }, required: true, description: '检索线索词，如 ["雪","主人"]' },
        limit: { type: 'number', description: '最多返回几条，默认 5' },
      },
      async execute(args) {
        const hits = await core.recall({ cues: (args.cues ?? []).map(String), limit: args.limit ?? 5 }, 'llm-tool');
        if (!hits.length) return '（暂时没有想起相关的事）';
        return hits.map((h) => `• ${h.record.content}（${h.record.kind}，激活 ${h.activation.toFixed(2)}）`).join('\n');
      },
    })));
    offs.push(ctx.tools.register(defineTool({
      name: 'memory-remember',
      description: '把一件重要的事写进长期记忆（经记忆网关自动打标与星图关联）。只记长期有价值的事：约定、喜好、重要事件、强烈情绪。',
      parameters: {
        content: { type: 'string', required: true, description: '要记住的事，一句话' },
        entities: { type: 'array', items: { type: 'string' }, description: '关联实体，如 ["主人","火锅"]' },
        importance: { type: 'number', description: '0~1 重要度，默认 0.5' },
        emotion: { type: 'string', description: '情绪词，如 开心/心疼' },
      },
      async execute(args) {
        const emotion = args.emotion ? { valence: 0, arousal: 0.5, label: String(args.emotion) } : undefined;
        const r = await core.write({
          content: String(args.content), kind: 'episodic',
          entities: (args.entities ?? []).map(String), importance: args.importance ?? 0.5, emotion,
        }, 'llm-tool');
        return `已记下（${r.layer} 层，关联 ${r.starmapNodeIds.length} 个星图节点）`;
      },
    })));
    diag('LLM 记忆工具已注册：memory-recall / memory-remember');
    return () => offs.forEach((off) => { try { off(); } catch {} });
  }).catch((e) => { diag(`registerTools error: ${e?.message}`); return false; });
}

// ---------- 仪表盘 HTTP 服务 ----------
function startDashboard(port, rootDir) {
  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://localhost');
    // CORS：允许 DSH 客户端页面跨源读取仪表盘 API
    res.setHeader('access-control-allow-origin', '*');
    res.setHeader('access-control-allow-headers', 'content-type');
    res.setHeader('access-control-allow-methods', 'GET,POST,OPTIONS');
    if (req.method === 'OPTIONS') { res.writeHead(204); res.end(); return; }
    try {
      if (url.pathname === '/api/stats') {
        const bank = core.memory.gateway.bank;
        const starmap = core.memory.gateway.starmap.export();
        const all = bank.all();
        const byLayer = (l) => bank.byLayer(l).length;
        json(res, {
          ok: true,
          memory: { hot: byLayer('hot'), warm: byLayer('warm'), cold: byLayer('cold'), total: all.length },
          starmap: { nodes: starmap.nodes.length, edges: starmap.edges.length },
          activity: core.stats,
          pipeline: core.efficiency.summary(),
          uptimeMin: Math.round((Date.now() - core.stats.startedAt) / 60000),
        });
      } else if (url.pathname === '/api/starmap') {
        const shape = core.memory.gateway.starmap.export();
        const weightOf = new Map(core.memory.gateway.bank.all().map((r) => [r.id, r.weight]));
        json(res, {
          ok: true,
          nodes: shape.nodes.map((n) => ({
            id: n.id, label: n.label, type: n.type, degree: n.recordIds.length,
            activation: n.baseActivation,
            weight: Math.max(0, ...n.recordIds.map((id) => weightOf.get(id) ?? 0)),
          })),
          edges: shape.edges,
        });
      } else if (url.pathname === '/api/chat-context') {
        // QQ 聊天拟人化上下文：近期记忆 + 最新日记 + 心情基线 —— 回复带人生连续感
        const now = Date.now();
        const all = core.memory.gateway.bank.all();
        const recent = all
          .filter((r) => r.kind !== 'semantic' && now - r.createdAt < 48 * 3600 * 1000)
          .sort((a, b) => b.createdAt - a.createdAt).slice(0, 6)
          .map((r) => ({ content: r.content, at: r.createdAt, kind: r.kind, emotion: r.emotion?.label }));
        const diary = all.filter((r) => r.source === 'diary' && r.kind === 'semantic')
          .sort((a, b) => b.createdAt - a.createdAt)[0];
        json(res, {
          ok: true,
          recent,
          lastDiary: diary ? { content: diary.content.slice(0, 120), at: diary.createdAt } : null,
          identity: all.filter((r) => r.kind === 'semantic' && r.source !== 'diary').slice(-3).map((r) => r.content),
          wokeAt: core.stats.wokeAt ?? null,
        });
      } else if (url.pathname === '/api/recall' && req.method === 'POST') {
        // QQ 聊天记忆激活：{ text, mood? } → 激活扩散命中（含扩散路径）
        const body = await readBody(req);
        const { extractCues } = await import('./connectors.js');
        const hits = await core.recall({ cues: extractCues(body.text ?? ''), emotion: body.mood, limit: body.limit ?? 5 }, 'qq-chat');
        json(res, { ok: true, hits: hits.map((h) => ({ content: h.record.content, activation: h.activation, path: h.path, kind: h.record.kind })) });
      } else if (url.pathname === '/api/remember' && req.method === 'POST') {
        // QQ 聊天沉淀：{ content, entities?, importance?, emotionLabel? }
        const body = await readBody(req);
        if (!body.content) { json(res, { ok: false, error: 'content required' }, 400); return; }
        const emotion = body.emotionLabel ? { valence: body.valence ?? 0, arousal: body.arousal ?? 0.5, label: String(body.emotionLabel) } : undefined;
        const r = await core.write({
          content: String(body.content), kind: body.kind ?? 'episodic',
          entities: (body.entities ?? []).map(String), importance: body.importance ?? 0.5, emotion,
        }, 'qq-chat');
        json(res, { ok: true, ...r });
      } else if (url.pathname === '/api/loop' && req.method === 'POST') {
        // QQ 聊天完整闭环：{ text, source? } → 感知→评估→记忆激活→沉淀
        const body = await readBody(req);
        if (!body.text) { json(res, { ok: false, error: 'text required' }, 400); return; }
        const { runClosedLoop } = await import('./connectors.js');
        const out = await runClosedLoop({ text: String(body.text), source: body.source ?? 'qq' });
        json(res, {
          ok: true,
          memories: out.hits.map((h) => ({ content: h.record.content, activation: h.activation, path: h.path })),
          wrote: out.write.id,
          mood: out.context.mood ?? null,
        });
      } else if (url.pathname === '/' || url.pathname === '/index.html') {
        res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
        res.end(dashboardHtml);
      } else {
        res.writeHead(404); res.end('not found');
      }
    } catch (e) {
      json(res, { ok: false, error: String(e?.message ?? e) }, 500);
    }
  });
  return new Promise((resolve) => {
    server.once('error', (e) => { diag(`dashboard port ${port} 不可用: ${e?.code}`); resolve(null); });
    server.listen(port, '127.0.0.1', () => { diag(`dashboard: http://127.0.0.1:${port}`); resolve(server); });
  });
}

function json(res, data, code = 200) {
  res.writeHead(code, { 'content-type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(data));
}

/** 读取请求体（JSON，限 64KB） */
function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > 64 * 1024) { reject(new Error('body too large')); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => {
      try { resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf-8')) : {}); }
      catch (e) { reject(e); }
    });
    req.on('error', reject);
  });
}

// ---------- DSH 插件入口 ----------
export const name = 'dsh-fish-mind';
// settings seam：等 settings 服务就绪后再 activate（对齐 dsh-autostart 的做法）
export const inject = ['settings', 'tools', 'timer', 'sessions'];

let running = false;

export async function apply(ctx) {
  if (running) return;
  running = true;

  const dshHome = process.env.DSH_HOME || 'D:/LtFish/.dsh';
  const rootDir = path.join(dshHome, 'memory');
  const port = Number(process.env.DSH_MEMORY_DASHBOARD_PORT || 3199);

  await core.init(rootDir);
  diag(`记忆系统就绪：${rootDir}`);

  // 职责边界（中枢与记忆分离）：总线/器官/闭环调度/循环节奏/会话链路
  // 已迁至 dsh-cognitive-core；本插件只保留记忆系统本体 + 仪表盘 + LLM 记忆工具。
  // 醒来/巩固/衰减由中枢的循环调用 core.wake()/slowTick()/reflect() 驱动。

  await registerTools(ctx);

  core._server = await startDashboard(port, rootDir);

  // 退出前落盘
  const flushOnExit = () => { try { core.memory.gateway.bank.save(); } catch {} };
  process.on('exit', flushOnExit);
  diag('dsh-fish-mind 激活完成（记忆系统本体）');
}

export function deactivate() {
  clearInterval(core._slowTimer); clearInterval(core._offlineTimer);
  core._server?.close();
  running = false;
}
