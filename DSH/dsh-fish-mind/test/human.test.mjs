/** 拟人记忆全链路验证：门控/归并/再学习/干扰遗忘/度量。运行：node test/human.test.mjs */
import { core, apply } from '../lib/index.js';
import { blur } from '../lib/vendor/index.js';
import { rmSync } from 'node:fs';

// 每次运行用全新数据目录（隔离状态，可重复验证）
const home = 'D:/LtFish/dsh-fish-mind/data-smoke/human/';
rmSync(home, { recursive: true, force: true });
process.env.DSH_HOME = home;
process.env.DSH_MEMORY_DASHBOARD_PORT = '3312';
await apply({ tools: null });

// 1. 显著性门控：琐事留淡痕，重要事全额入存
await core.write({ content: '今天天气还行，我说了一句随便什么', kind: 'episodic', entities: [], importance: 0.1 });
const strong = await core.write({ content: '主人说明天生日，想要一条蓝色围巾', kind: 'episodic', entities: ['主人', '生日', '围巾'], importance: 0.9, emotion: { valence: 0.8, arousal: 0.6, label: '期待' } });
const all1 = core.memory.gateway.bank.all();
const trivial = all1.find((r) => r.content.includes('天气还行'));
const bday = all1.find((r) => r.content.includes('生日'));
const gateOk = trivial && bday && trivial.weight < bday.weight;
console.log('门控: 琐事', trivial?.weight?.toFixed(2), '< 重要事', bday?.weight?.toFixed(2), gateOk ? '✓' : '✗');

// 2. 重复内容归并（重访巩固而非重记）
const before = all1.length;
await core.write({ content: '主人说明天生日，想要一条蓝色围巾', kind: 'episodic', entities: ['主人'], importance: 0.9 });
const all2 = core.memory.gateway.bank.all();
const merged = all2.length === before && all2.find((r) => r.id === strong.id && r.accessCount >= 1);
console.log('重复归并: 记录数', before, '→', all2.length, '且访问+1', merged ? '✓' : '✗');

// 3. 遗忘 → 再学习（rekindle）：模糊记忆被强线索想起，细节恢复
bday.weight = 0.01; bday.createdAt = Date.now() - 400 * 86400000; bday.lastAccessedAt = Date.now() - 400 * 86400000;
const blurred = blur(bday);
core.memory.gateway.bank.put(blurred);
const reHits = await core.recall({ cues: ['生日', '围巾'], limit: 3 });
const reHit = reHits.find((h) => h.record.id === blurred.id);
const restored = reHit && reHit.record.content.includes('生日');
console.log('再学习: 模糊记忆强线索命中', reHit ? '✓(act=' + reHit.activation.toFixed(2) + ')' : '✗', '; 细节恢复', restored ? '✓' : '✗', '; 权重回补', reHit ? reHit.record.weight.toFixed(2) : '-');

// 4. 干扰性遗忘：相似旧记忆被新版本抑制
const oldV = await core.write({ content: '拼团还没有开，要等通知', kind: 'episodic', entities: ['拼团'], importance: 0.6 });
const oldBefore = core.memory.gateway.bank.get(oldV.id);
const r2 = await core.write({ content: '拼团已经开了，不用再等通知', kind: 'episodic', entities: ['拼团'], importance: 0.6 });
const oldRec = core.memory.gateway.bank.get(oldV.id);
const interfOk = oldRec && oldRec.weight < 0.6;
console.log('干扰遗忘: 旧版本被新版本抑制', oldRec && interfOk ? '✓(w=' + oldRec.weight.toFixed(2) + ')' : '✗',
  '[调试] before=' + oldBefore?.weight?.toFixed(2), 'after=' + oldRec?.weight?.toFixed(2), 'dup-path=' + (r2.id === oldV.id));

// 5. 链路度量仍正常
const stats = await (await fetch('http://127.0.0.1:3312/api/stats')).json();
const metricsOk = !!stats.pipeline?.recall;
console.log('链路度量:', metricsOk ? 'recall p95=' + stats.pipeline.recall.p95 + 'ms ✓' : '缺失 ✗');

const ok = gateOk && merged && reHit && restored && interfOk && metricsOk;
console.log(ok ? '✅ 拟人记忆全链路（产生/学习/遗忘/再学习）验证通过' : '❌ 存在失败项');
process.exit(ok ? 0 : 1);
