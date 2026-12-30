// dsh-cognitive-core —— 数字中枢插件（host 半）
//
// 中枢与记忆分离（架构第一部分）：本插件只负责"怎么想、调用谁"——
//   · CognitiveCore 总线：器官注册 / 事件分发 / 体检
//   · 五步运行闭环调度：感知→评估→记忆激活→决策仲裁→表达+沉淀
//   · 循环节奏：快循环（会话链路）、慢循环（衰减+关心）、离线循环（巩固+日记+快照）
//   · 会话记忆链路：web/QQ 会话的每轮注入与缓冲沉淀
//   · 全器官联通适配：feiyu-mood / pet / speak-up / qq-bridge / fish-brain
// 记忆系统本体（三件套+网关+仪表盘）在 dsh-fish-mind；两者经 core 单例联通。
import http from 'node:http';
import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';
import { core } from 'dsh-fish-mind/lib/index.js';
import { createEfficiency } from 'dsh-fish-mind/lib/efficiency.js';
import { coreDashboardHtml } from './dashboard.js';

// 中枢是对外门面：core 单例经此再导出（器官插件 import { core } from 'dsh-cognitive-core'）
export { core };

// 事件环缓冲（仪表盘事件流）：最近 80 条总线事件
const eventLog = [];
function logEvent(event, detail) {
  eventLog.push({ at: Date.now(), event, detail: String(detail ?? '').slice(0, 120) });
  if (eventLog.length > 80) eventLog.shift();
}

const DIAG = path.join(os.tmpdir(), 'dsh-cognitive-core.log');
function diag(msg) {
  try { fs.appendFileSync(DIAG, `[${new Date().toISOString()}] ${msg}\n`); } catch {}
}

// ---------- 器官角色与注册表 ----------

export const ROLES = {
  sense: '感知（耳朵）',       // astrbot-ingress / qqbot / qq-agent-presets / qq-bridge
  impulse: '内驱力脉冲',       // dsh-speak-up
  mood: '边缘系统（情绪）',    // dsh-feiyu-mood
  body: '表达执行（身体）',    // dsh-pet
  motion: '运动皮层（技能）',  // dsh-skills-manager
  brain: '大脑（本地模型）',   // dsh-fish-brain（glm4:9b 定向优化器官）
};

const organs = new Map();

/** 器官注册（由各插件在 apply 时调用） */
export function registerOrgan({ name, role, handlers = {} }) {
  if (!ROLES[role]) throw new Error(`未知器官角色: ${role}`);
  organs.set(name, { name, role, handlers, registeredAt: Date.now() });
  const offs = Object.entries(handlers).map(([event, fn]) => core.on(event, fn));
  core.emit('organ/registered', { name, role });
  return () => { offs.forEach((off) => off()); organs.delete(name); };
}

/** 器官向总线发声 */
export function organEmit(organName, event, payload) {
  const organ = organs.get(organName);
  if (!organ) throw new Error(`未注册的器官: ${organName}`);
  core.emit(event, { ...payload, organ: organName, role: organ.role });
}

/** 中枢体检 */
export function healthCheck() {
  return {
    memoryReady: !!core.memory,
    organs: [...organs.values()].map(({ name, role, registeredAt }) => ({ name, role, registeredAt })),
    missingRoles: Object.keys(ROLES).filter((r) => ![...organs.values()].some((o) => o.role === r)),
  };
}

// ---------- 五步运行闭环 ----------

/** 零依赖线索提取：西文按词、中文按 2-gram 切片（星图 label 精确+包含匹配） */
export function extractCues(text) {
  const cues = new Set();
  for (const w of String(text).split(/[^\p{Script=Han}\p{L}\p{N}]+/u)) {
    if (w.length < 2) continue;
    if (/\p{Script=Han}/u.test(w)) {
      for (let i = 0; i + 2 <= w.length; i++) cues.add(w.slice(i, i + 2));
    } else {
      cues.add(w);
    }
  }
  return [...cues].slice(0, 12);
}

/** 五步闭环：感知 → 评估(心情) → 记忆激活 → 决策仲裁 → 表达 + 沉淀 */
export async function runClosedLoop(senseEvent) {
  const { text, source } = senseEvent;
  const mood = organs.has('dsh-feiyu-mood') ? core.emit('mood/query', { text }) ?? undefined : undefined;
  const cues = extractCues(text);
  const hits = await core.recall({ cues, emotion: mood }, 'closed-loop');
  const context = { text, mood, memories: hits.map((h) => ({ content: h.record.content, path: h.path, activation: h.activation })) };
  core.emit('decision/context-ready', context);
  const result = await core.write({ content: text, kind: 'episodic', entities: cues, importance: 0.3, emotion: mood }, 'closed-loop:' + source);
  return { hits, context, write: result };
}

// ---------- 器官适配（read-only / 零侵入） ----------

const dshHome = () => process.env.DSH_HOME || 'D:/LtFish/.dsh';

/** feiyu-mood 心情 0~100（基线 70）→ EmotionTag */
export function moodToEmotionTag(mood) {
  const v = Math.max(-1, Math.min(1, (mood - 70) / 30));
  return { valence: v, arousal: Math.min(1, Math.abs(v) * 0.7 + 0.2), label: v >= 0.3 ? '开心' : v <= -0.3 ? '低落' : '平静' };
}

function readFeiyuMood() {
  try {
    const raw = JSON.parse(fs.readFileSync(path.join(dshHome(), 'feiyu-mood', 'state.json'), 'utf-8'));
    const mood = raw?.moods?.__default__?.mood ?? raw?.moods?.default?.mood;
    if (typeof mood !== 'number') return undefined;
    return moodToEmotionTag(mood);
  } catch {
    return undefined;
  }
}

/** pet 脉冲文件：醒来/关心事件落盘，dsh-pet 可零侵入轮询 */
function writePulse(event, payload) {
  try {
    const dir = path.join(dshHome(), 'fish-mind');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'pulse.json'), JSON.stringify({ event, payload, at: Date.now() }, null, 2), 'utf-8');
  } catch {}
}

function registerBuiltinOrgans() {
  const offs = [];
  // 内置适配注册为正式器官（healthCheck 可见、runClosedLoop 的 organs.has 判定生效）
  registerOrgan({ name: 'dsh-feiyu-mood', role: 'mood', handlers: { 'mood/query': () => readFeiyuMood() } });
  registerOrgan({ name: 'dsh-pet', role: 'body', handlers: {} });
  registerOrgan({ name: 'dsh-speak-up', role: 'impulse', handlers: {} });
  offs.push(core.on('memory/woke', (w) => writePulse('woke', { recentCount: w.recent?.length ?? 0 })));
  offs.push(core.on('core/concern', (c) => writePulse('concern', { reason: c.reason, memories: c.memories?.length ?? 0 })));
  offs.push(core.on('impulse/pulse-request', (p) => core.emit('impulse/forwarded', { ...p, memoryHint: !!core.memory })));
  return () => offs.forEach((off) => off());
}

// ---------- 会话记忆链路（web/QQ 通用） ----------

const mountedSessions = new Map();

function mountSessions(ctx) {
  const sessionsRoot = path.join(dshHome(), 'sessions');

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
    let recallSnapshot = '';
    // 会话缓冲（工作记忆）：攒 5 条或静默 2.5 分钟后批量写入（显著性门控滤琐事）
    const buffer = [];
    let flushTimer = null;

    function flush() {
      if (flushTimer) { clearTimeout(flushTimer); flushTimer = null; }
      if (!buffer.length) return;
      const batch = buffer.splice(0, buffer.length);
      const merged = batch.join('；').slice(0, 400);
      core.write({ content: merged, kind: 'episodic', entities: [], importance: batch.length >= 3 ? 0.4 : 0.3 },
        'session-buffer:' + sid.slice(0, 12)).catch((e) => diag(`会话缓冲写入失败: ${e?.message}`));
    }

    function bufferMsg(text) {
      buffer.push(String(text).slice(0, 120));
      if (buffer.length >= 5) return flush();
      if (flushTimer) clearTimeout(flushTimer);
      flushTimer = setTimeout(flush, 2.5 * 60 * 1000);
      flushTimer.unref?.();
    }

    offs.push(agent.ctx.on('agent/inbox/inserted', (payload) => {
      try {
        const msg = payload?.message ?? payload;
        const text = typeof msg === 'string' ? msg : (msg?.text ?? msg?.content ?? '');
        if (!text) return;
        lastUserText = String(text).slice(0, 500);
        core.recall({ cues: extractCues(lastUserText), limit: 4 }, 'session:' + sid.slice(0, 12))
          .then((hits) => {
            recallSnapshot = hits.length
              ? '【想起来的事】\n' + hits.map((h) => `- ${h.record.content}（${h.record.kind}）`).join('\n')
              : '';
          })
          .catch(() => {});
      } catch {}
    }));

    offs.push(agent.ctx.systemPrompt?.context?.({
      name: 'memory-core-recall',
      order: 900,
      interpolate: false,
      text: () => recallSnapshot,
    }));

    offs.push(agent.ctx.on('agent/turn-stopping', () => {
      if (!lastUserText || lastUserText.length < 4) return;
      const text = lastUserText;
      lastUserText = '';
      bufferMsg(text);
    }));

    return offs;
  }

  function unmount(entry) {
    for (const off of entry.offs) { try { off(); } catch {} }
  }

  function rescan() {
    for (const sid of listSessionIds()) {
      const agent = agentOf(sid);
      if (!agent) continue;
      const held = mountedSessions.get(sid);
      if (held && held.agent === agent) continue;
      if (held) { unmount(held); mountedSessions.delete(sid); }
      try {
        const offs = mountFor(agent, sid);
        mountedSessions.set(sid, { agent, offs });
        diag(`会话 ${sid.slice(0, 18)}… 已接入中枢链路（注入+缓冲沉淀）`);
      } catch (e) {
        diag(`会话 ${sid.slice(0, 18)}… 挂载失败: ${e?.message}`);
      }
    }
  }

  rescan();
  return setInterval(rescan, 10 * 1000);
}

// ---------- QQ 链路（安全闭环驱动） ----------

async function runClosedLoopSafe({ text, source }) {
  try {
    const out = await runClosedLoop({ text: String(text ?? ''), source: source ?? 'qq' });
    diag(`qq 闭环：召回 ${out.hits.length} 条，写入 ${out.write?.id ?? '-'}`);
    return out;
  } catch (e) {
    diag(`qq 闭环失败: ${e?.message}`);
    return { hits: [], write: null, context: null };
  }
}

// ---------- 轻量中枢 API（:3197） ----------

async function startCoreApi() {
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
      if (url.pathname === '/' || url.pathname === '/index.html') {
        res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
        res.end(coreDashboardHtml);
      } else if (url.pathname === '/api/core/health') {
        return json({ ok: true, ...healthCheck() });
      } else if (url.pathname === '/api/core/stats') {
        // 心跳类事件不进流（太吵），只留器官/闭环/记忆事件
        return json({
          ok: true,
          activity: core.stats ?? {},
          pipeline: core.efficiency?.summary() ?? {},
          events: eventLog,
          uptimeMin: core.stats?.startedAt ? (Date.now() - core.stats.startedAt) / 60000 : 0,
        });
      } else if (url.pathname === '/api/core/loop' && req.method === 'POST') {
        if (!body.text) return json({ ok: false, error: 'text required' }, 400);
        const out = await runClosedLoopSafe({ text: String(body.text), source: body.source ?? 'api' });
        return json({
          ok: true,
          memories: out.hits.map((h) => ({ content: h.record.content, activation: h.activation, path: h.path })),
          wrote: out.write?.id ?? null,
          mood: out.context?.mood ?? null,
        });
      } else {
        res.writeHead(404); res.end('not found');
      }
    } catch (e) { json({ ok: false, error: String(e?.message ?? e) }, 500); }
  });
  const port = Number(process.env.DSH_CORE_API_PORT || 3197);
  return new Promise((resolve) => {
    server.once('error', (e) => { diag(`core api 端口 ${port} 不可用: ${e?.code}`); resolve(null); });
    server.listen(port, '127.0.0.1', () => { diag(`core api: http://127.0.0.1:${port}`); resolve(server); });
  });
}

// ---------- DSH 插件入口 ----------

export const name = 'dsh-cognitive-core';
export const inject = ['settings', 'timer', 'sessions'];

let running = false;

export async function apply(ctx) {
  if (running) return;
  running = true;
  diag('dsh-cognitive-core 激活（数字中枢）');

  // 等记忆系统就绪（dsh-fish-mind 的 core 单例）：先立即检查，未就绪才轮询
  // （定时器不能 unref——否则事件循环空转时进程退出，顶层 await 永不结算）
  if (!core.memory) {
    await new Promise((resolve) => {
      const wait = setInterval(() => {
        if (core.memory) { clearInterval(wait); resolve(); }
      }, 500);
    });
  }
  diag('记忆系统已就绪，中枢开始调度');

  // 事件流采集（仪表盘事件环缓冲）
  const evOffs = [
    core.on('organ/registered', (p) => logEvent('organ/registered', p?.name + ' (' + p?.role + ')')),
    core.on('memory/recalled', (p) => logEvent('memory/recalled', (p?.hits?.length ?? 0) + ' 条 @ ' + (p?.source ?? ''))),
    core.on('memory/written', (p) => logEvent('memory/written', (p?.source ?? '') + ' → ' + (p?.layer ?? ''))),
    core.on('memory/reflected', (p) => logEvent('memory/reflected', '巩固语义 ' + (p?.consolidate?.semanticCreated ?? 0) + ' 条')),
    core.on('core/concern', (c) => logEvent('core/concern', c?.reason ?? '')),
    core.on('memory/woke', () => logEvent('memory/woke', '从记忆中醒来')),
  ];
  const prevUnmount = core._unmountOrgans;
  core._unmountOrgans = () => { evOffs.forEach((off) => off()); prevUnmount?.(); };

  // 器官适配 + QQ 链路器官
  core._unmountOrgans = registerBuiltinOrgans();
  try {
    registerOrgan({
      name: 'qq-bridge',
      role: 'sense',
      handlers: { 'qq/message-received': (payload) => runClosedLoopSafe(payload) },
    });
    core.qqEmit = (text, source) => organEmit('qq-bridge', 'qq/message-received', { text, source });
    diag('QQ 聊天链路已注册为中枢器官（qq-bridge: sense）');
  } catch (e) { diag(`organ qq: ${e?.message}`); }

  // 会话记忆链路调度（快循环）
  try {
    core._sessionScan = mountSessions(ctx);
    core._sessionScan.unref?.();
  } catch (e) { diag(`mountSessions: ${e?.message}`); }

  // 慢循环（30min）：衰减+落盘+情绪共振关心；离线循环（24h）：巩固+日记+快照
  const SLOW_MS = 30 * 60 * 1000;
  const OFFLINE_MS = 24 * 60 * 60 * 1000;
  core._slowTimer = setInterval(() => { core.slowTick().catch((e) => diag(`slowTick: ${e?.message}`)); }, SLOW_MS);
  core._offlineTimer = setInterval(() => { core.reflect().catch((e) => diag(`reflect: ${e?.message}`)); }, OFFLINE_MS);
  core._slowTimer.unref?.(); core._offlineTimer.unref?.();

  // 醒来机制
  core.wake().then((w) => diag(`醒来：近期片段 ${w.recent.length} 条，身份记忆 ${w.identity.length} 条`)).catch((e) => diag(`wake: ${e?.message}`));

  // 中枢 API
  core._coreApi = await startCoreApi();
  diag('dsh-cognitive-core 激活完成');
}

export function deactivate() {
  clearInterval(core._slowTimer); clearInterval(core._offlineTimer); clearInterval(core._sessionScan);
  core._coreApi?.close();
  core._unmountOrgans?.();
  running = false;
}
