// dsh-autostart —— 开机自启动管理插件（host 半，无浏览器半）。
//
// 功能：DSH 启动时，确保 Windows「启动」文件夹里的三个启动项就位：
//   1. DeepSeek Harness 本体（D:\DSH\DeepSeek Harness.exe）
//   2. SnowLuma（node index.mjs，最小化窗口）
//   3. qq-bridge（start.bat，最小化窗口，自带守护重连）
//
// 设计要点：
//   - 幂等：启动项文件已存在且内容一致时不重写；
//   - 由本插件托管写入的文件带「managed by dsh-autostart」标记头，
//     只覆盖带同一标记的文件，不碰用户手写的启动项；
//   - 只写启动项、不立即拉起进程：DSH 启动时 SnowLuma / qq-bridge 大概率已经
//     被各自的启动项拉起来了，重复 spawn 会造成双实例（端口冲突 / 锁文件报错）。
//
// 结构与 qq-mode-console 一致：
//   - cordis.patch.yml 的 entry id 必须等于命名空间名（`dsh-autostart`）；
//   - Config 里至少一个字段带 `.extra('volatile', true)`（DSH 0.2.0 的可写判定）；
//   - 不调用 `ctx.settings.register()`（0.2.0 已删除该 API）。
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import z from '@deepseek-ai/schemastery';

const MARKER = 'managed by dsh-autostart plugin';
const DIAG = process.env.DSH_AUTOSTART_DIAG ?? path.join(os.tmpdir(), 'dsh-autostart-plugin.log');

function diag(msg) {
  try {
    fs.mkdirSync(path.dirname(DIAG), { recursive: true });
    fs.appendFileSync(DIAG, `[${new Date().toISOString()}] ${msg}\n`);
  } catch {}
}

/** Windows 当前用户的启动文件夹。 */
function startupDir() {
  return path.join(process.env.APPDATA ?? path.join(os.homedir(), 'AppData', 'Roaming'),
    'Microsoft', 'Windows', 'Start Menu', 'Programs', 'Startup');
}

/** 生成一个启动项 bat 的内容。 */
function batContent(lines) {
  return ['@echo off', `rem ${MARKER} — do not edit; edit plugin settings instead`, ...lines, ''].join('\r\n');
}

/** 只覆盖「由本插件托管」的启动项：存在但不是我们写入的文件会被保留并告警。 */
function ensureStartupEntry(dir, filename, lines) {
  const file = path.join(dir, filename);
  const want = batContent(lines);
  try {
    if (fs.existsSync(file)) {
      const cur = fs.readFileSync(file, 'utf8');
      if (cur.includes(MARKER)) {
        if (cur === want) {
          diag(`${filename}: up-to-date`);
          return 'unchanged';
        }
      } else {
        diag(`${filename}: exists but NOT managed by this plugin — left untouched`);
        return 'skipped-foreign';
      }
    }
    fs.writeFileSync(file, want, 'utf8');
    diag(`${filename}: written`);
    return 'written';
  } catch (error) {
    diag(`${filename}: FAILED ${error?.message ?? error}`);
    return 'failed';
  }
}

/** 移除一个由本插件托管的启动项：不是我们写入的文件不碰。 */
function removeStartupEntry(dir, filename) {
  const file = path.join(dir, filename);
  try {
    if (!fs.existsSync(file)) return 'absent';
    const cur = fs.readFileSync(file, 'utf8');
    if (!cur.includes(MARKER)) {
      diag(`${filename}: exists but NOT managed by this plugin — left untouched`);
      return 'skipped-foreign';
    }
    fs.unlinkSync(file);
    diag(`${filename}: removed`);
    return 'removed';
  } catch (error) {
    diag(`${filename}: FAILED ${error?.message ?? error}`);
    return 'failed';
  }
}

// 各启动项的用户开关（独立于宿主配置文件，存插件根目录 state.json）：
// 形如 { dsh: true, snowluma: false }，未出现的键视为启用。
const STATE_FILE = process.env.DSH_AUTOSTART_STATE
  ?? path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'state.json');

function loadDisabled() {
  try {
    const raw = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8'));
    return raw && typeof raw === 'object' ? raw : {};
  } catch {
    return {};
  }
}

function saveDisabled(map) {
  try {
    fs.writeFileSync(STATE_FILE, JSON.stringify(map, null, 2) + '\n', 'utf8');
    return true;
  } catch (error) {
    diag(`state.json 写入失败: ${error?.message ?? error}`);
    return false;
  }
}

export const name = 'dsh-autostart';
// settings seam：等 settings 服务就绪后再 activate。
export const inject = ['settings'];

export const Config = z.object({
  ensureDsh: z.boolean().default(true)
    .description('确保 DeepSeek Harness 本体在启动文件夹里').extra('volatile', true),
  dshPath: z.string().default('D:\\DSH\\DeepSeek Harness.exe')
    .description('DeepSeek Harness 可执行文件路径').extra('volatile', true),
  dshHome: z.string().default('D:\\LtFish\\.dsh')
    .description('DSH_HOME（数据根目录）；写进启动脚本确保开机启动时也生效').extra('volatile', true),
  ensureSnowluma: z.boolean().default(true)
    .description('确保 SnowLuma 在启动文件夹里').extra('volatile', true),
  snowlumaHome: z.string().default('D:\\LtFish\\snowluma')
    .description('SnowLuma 目录（含 index.mjs）').extra('volatile', true),
  ensureQqBridge: z.boolean().default(true)
    .description('确保 qq-bridge 在启动文件夹里').extra('volatile', true),
  qqBridgeStartBat: z.string().default('D:\\LtFish\\qq-bridge\\start.bat')
    .description('qq-bridge 的 start.bat 路径').extra('volatile', true),
  ensureAstrBot: z.boolean().default(true)
    .description('确保 AstrBot 在启动文件夹里').extra('volatile', true),
  astrbotDir: z.string().default('D:\\LtFish\\astrbot')
    .description('AstrBot 目录（含 venv）').extra('volatile', true),
});

/** 四个启动项的清单：文件名 + 开关配置键 + 中文名。 */
const ENTRIES = [
  { key: 'dsh', file: 'dsh-app-autostart.bat', ensureKey: 'ensureDsh', label: 'DeepSeek Harness 本体' },
  { key: 'snowluma', file: 'snowluma-autostart.bat', ensureKey: 'ensureSnowluma', label: 'SnowLuma' },
  { key: 'qqBridge', file: 'qq-bridge-autostart.bat', ensureKey: 'ensureQqBridge', label: 'qq-bridge' },
  { key: 'astrBot', file: 'astrbot-autostart.bat', ensureKey: 'ensureAstrBot', label: 'AstrBot' },
];

/** 计算一个启动项当前在启动文件夹里的状态。 */
function entryState(entry, config) {
  if (config[entry.ensureKey] === false) return 'disabled';
  try {
    const file = path.join(startupDir(), entry.file);
    if (!fs.existsSync(file)) return 'missing';
    const cur = fs.readFileSync(file, 'utf8');
    return cur.includes(MARKER) ? 'ready' : 'foreign';
  } catch {
    return 'unknown';
  }
}

/** 幂等地确保全部启动项就位；已停用的项会移除其托管启动项。返回 { key: 结果 }。 */
function ensureAll(config) {
  const dir = startupDir();
  fs.mkdirSync(dir, { recursive: true });
  const results = {};

  if (config.ensureDsh !== false) {
    results.dsh = ensureStartupEntry(dir, 'dsh-app-autostart.bat', [
      // 显式携带 DSH_HOME：setx 写的用户环境变量要重新登录才对资源管理器生效，
      // 启动脚本自带一份，开机路径与手动启动行为一致。
      `set "DSH_HOME=${config.dshHome}"`,
      `start "" "${config.dshPath}"`
    ]);
  } else {
    results.dsh = removeStartupEntry(dir, 'dsh-app-autostart.bat');
  }
  if (config.ensureSnowluma !== false) {
    // SnowLuma 自带 node.exe（engines 要求 ^24.22.1，PATH 上的 node 可能偏旧）：
    // 目录里有就用自带的，没有才回落 PATH 上的 node。
    const bundledNode = path.join(config.snowlumaHome, 'node.exe');
    const nodeCmd = fs.existsSync(bundledNode) ? `${bundledNode}` : 'node';
    results.snowluma = ensureStartupEntry(dir, 'snowluma-autostart.bat', [
      `start "" /min cmd /c "cd /d ${config.snowlumaHome} && ${nodeCmd} index.mjs"`
    ]);
  } else {
    results.snowluma = removeStartupEntry(dir, 'snowluma-autostart.bat');
  }
  if (config.ensureQqBridge !== false) {
    results.qqBridge = ensureStartupEntry(dir, 'qq-bridge-autostart.bat', [
      `start "" /min cmd /c "${config.qqBridgeStartBat}"`
    ]);
  } else {
    results.qqBridge = removeStartupEntry(dir, 'qq-bridge-autostart.bat');
  }
  if (config.ensureAstrBot !== false) {
    results.astrBot = ensureStartupEntry(dir, 'astrbot-autostart.bat', [
      // AstrBot 的 venv 入口：astrbot.exe run（数据目录默认在 D:\LtFish\astrbot\data）
      `start "" /min cmd /c "cd /d ${config.astrbotDir} && venv\\Scripts\\astrbot.exe run"`
    ]);
  } else {
    results.astrBot = removeStartupEntry(dir, 'astrbot-autostart.bat');
  }

  return results;
}

// 状态接口（端口 3196）：给设置页读启动项状态、切换开关、触发一次重新确保。
const STATUS_PORT = 3196;
let lastConfig = null;
let server = null;

/** 合并宿主配置与用户开关：配置为 false 或 state.json 里停用的项都不确保。 */
function effectiveConfig() {
  const config = lastConfig ?? Config({});
  const disabled = loadDisabled();
  const merged = { ...config };
  for (const e of ENTRIES) {
    merged[e.ensureKey] = config[e.ensureKey] !== false && disabled[e.key] !== true;
  }
  return merged;
}

/** 读取一个 POST 请求的完整 body（utf8 文本）。 */
function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

/** 各随动服务的网页端入口：设置页显示运行状态并提供跳转。 */
const SERVICES = [
  { key: 'snowluma', label: 'SnowLuma 桌宠', url: 'http://127.0.0.1:5090' },
  { key: 'astrbot', label: 'AstrBot WebUI', url: 'http://127.0.0.1:6185' },
  { key: 'qqBridge', label: 'qq-bridge（OneBot API）', url: 'http://127.0.0.1:3000' },
];

/** 探测一个 HTTP 服务是否在线：1.2s 内有任何响应（含 4xx/5xx）即算在线。 */
function probeAlive(url) {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (ok) => { if (!settled) { settled = true; resolve(ok); } };
    try {
      const req = http.get(url, { timeout: 1200 }, (res) => { res.resume(); finish(true); });
      req.on('timeout', () => { req.destroy(); finish(false); });
      req.on('error', () => finish(false));
    } catch {
      finish(false);
    }
    setTimeout(() => finish(false), 1500);
  });
}

async function serviceStatus() {
  return Promise.all(SERVICES.map(async (s) => ({ ...s, alive: await probeAlive(s.url) })));
}

function startStatusServer() {
  if (server) return;
  server = http.createServer(async (req, res) => {
    const done = (code, body) => {
      res.writeHead(code, {
        'content-type': 'application/json; charset=utf-8',
        // 设置页与状态服务（127.0.0.1:3196）不同源：不带 CORS 头浏览器会拦截响应。
        'access-control-allow-origin': '*',
        'access-control-allow-methods': 'GET, POST, OPTIONS',
        'access-control-allow-headers': 'content-type',
      });
      res.end(JSON.stringify(body));
    };
    try {
      const url = new URL(req.url, 'http://localhost');
      // JSON POST 会先触发预检，必须应答，否则客户端报「服务不可达」。
      if (req.method === 'OPTIONS') {
        res.writeHead(204, {
          'access-control-allow-origin': '*',
          'access-control-allow-methods': 'GET, POST, OPTIONS',
          'access-control-allow-headers': 'content-type',
        });
        res.end();
        return;
      }
      if (url.pathname === '/api/status' && req.method === 'GET') {
        const config = effectiveConfig();
        done(200, {
          ok: true,
          startupDir: startupDir(),
          entries: ENTRIES.map((e) => ({
            ...e,
            state: entryState(e, config),
            enabled: config[e.ensureKey] !== false,
          })),
          services: await serviceStatus(),
        });
      } else if (url.pathname === '/api/toggle' && req.method === 'POST') {
        const body = JSON.parse((await readBody(req)) || '{}');
        const entry = ENTRIES.find((e) => e.key === body.key);
        if (!entry) {
          done(400, { ok: false, error: 'unknown key' });
          return;
        }
        const state = loadDisabled();
        if (body.enabled === false) state[entry.key] = true;
        else delete state[entry.key];
        if (!saveDisabled(state)) {
          done(500, { ok: false, error: '开关状态写入失败（state.json）' });
          return;
        }
        diag(`${entry.key}: toggled ${body.enabled === false ? 'off' : 'on'}`);
        done(200, { ok: true, results: ensureAll(effectiveConfig()) });
      } else if (url.pathname === '/api/ensure' && req.method === 'POST') {
        const results = ensureAll(effectiveConfig());
        done(200, { ok: true, results });
      } else {
        done(404, { ok: false, error: 'not found' });
      }
    } catch (error) {
      done(500, { ok: false, error: error?.message ?? String(error) });
    }
  });
  server.once('error', (e) => diag(`status api 端口 ${STATUS_PORT} 不可用: ${e?.code}`));
  server.listen(STATUS_PORT, '127.0.0.1', () => diag(`status api: http://127.0.0.1:${STATUS_PORT}`));
}

/** 装配钩子：DSH 每次启动都会跑一次；幂等，重复执行无副作用。 */
export function apply(ctx, config) {
  try {
    lastConfig = config;
    const results = ensureAll(effectiveConfig());
    startStatusServer();
    diag(`apply done: ${JSON.stringify(results)} (startup dir: ${startupDir()})`);
  } catch (error) {
    diag(`apply FAILED: ${error?.message ?? error}`);
  }
}
