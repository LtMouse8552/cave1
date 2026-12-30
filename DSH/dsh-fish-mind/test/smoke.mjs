/**
 * dsh-fish-mind 冒烟测试：插件 apply → 记忆写入/检索 → 仪表盘 API
 * 运行：node test/smoke.mjs
 */
import assert from 'node:assert/strict';
import { rmSync } from 'node:fs';
import { core, apply, name } from '../lib/index.js';

const rootDir = new URL('../data-smoke/memory/', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
rmSync(rootDir, { recursive: true, force: true });
process.env.DSH_HOME = rootDir.replace(/[\\/]memory[\\/]?$/, '');
process.env.DSH_MEMORY_DASHBOARD_PORT = '3199';

// 1. 插件激活（ctx.tools 为 null：工具注册走降级分支，不应抛错）
await apply({ tools: null, timer: null });
assert.equal(name, 'dsh-fish-mind');
console.log('✔ 插件激活，记忆系统就绪');

// 2. 经联通层写入 + 检索（事件总线监听）
let written = 0, recalled = 0;
core.on('memory/written', () => written++);
core.on('memory/recalled', () => recalled++);
await core.write({ content: '主人第一次打雪仗，很开心', kind: 'episodic', entities: ['主人', '雪'], importance: 0.5, emotion: { valence: 0.8, arousal: 0.7 } });
await core.write({ content: '主人说下雪天怕冷，要穿厚点', kind: 'episodic', entities: ['主人', '雪'], importance: 0.4 });
const hits = await core.recall({ cues: ['雪'] });
assert.ok(hits.length >= 2, `应命中≥2条，实际 ${hits.length}`);
assert.ok(written >= 2 && recalled >= 1, '事件总线应收到 written/recalled 事件');
console.log(`✔ 联通层闭环：写入 ${written} 条、检索 ${hits.length} 条、事件总线正常`);

// 3. 离线反思（巩固 + 衰减 + 落盘）
const r = await core.reflect();
assert.ok(r.consolidate.semanticCreated >= 1, '应归纳出语义记忆');
console.log('✔ 离线反思：巩固', r.consolidate, '衰减', r.decay);

// 4. 仪表盘 API
const stats = await (await fetch('http://127.0.0.1:3199/api/stats')).json();
assert.equal(stats.ok, true);
assert.ok(stats.memory.total >= 3, `记忆总数应≥3，实际 ${stats.memory.total}`);
assert.ok(stats.starmap.nodes >= 3 && stats.starmap.edges >= 1);
const sm = await (await fetch('http://127.0.0.1:3199/api/starmap')).json();
assert.equal(sm.ok, true);
assert.ok(sm.nodes.length >= 3 && sm.edges.length >= 1);
const page = await (await fetch('http://127.0.0.1:3199/')).text();
assert.ok(page.includes('数字中枢') && page.includes('canvas'), '仪表盘页面应可访问');
console.log('✔ 仪表盘 http://127.0.0.1:3199 ：stats / starmap / 页面 全部正常');
console.log('\n✅ 冒烟测试全部通过');
process.exit(0);
