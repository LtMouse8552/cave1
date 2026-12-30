/**
 * 记忆系统闭环测试：写入 → 检索 → 巩固 → 衰减 → fish-memory 后备
 * 运行：先 npm run build，再 node --test dist/test/
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createMemorySystem, MemoryGateway } from '../index.js';
import { encode } from '../framework/encoder.js';
import { retention, blur, targetLayer } from '../framework/decay.js';
import { StarMap } from '../starmap/StarMap.js';
import { FishMemoryAdapter } from '../gateway/FishMemoryAdapter.js';
let dir;
before(async () => {
    dir = await mkdtemp(join(tmpdir(), 'dsh-mem-test-'));
});
after(async () => {
    await rm(dir, { recursive: true, force: true });
});
test('编码：情绪记忆重要度下限生效', () => {
    const rec = encode({ content: 'x', kind: 'emotional', entities: ['主人'], importance: 0.2, emotion: { valence: 0.9, arousal: 0.8 } });
    assert.equal(rec.importance, 0.6);
    const plain = encode({ content: 'y', kind: 'episodic', entities: [], importance: 0.2 });
    assert.equal(plain.importance, 0.2);
});
test('艾宾浩斯：时间越久保留率越低；强度高衰减慢', () => {
    const now = Date.now();
    const weak = encode({ content: 'w', kind: 'episodic', entities: [], importance: 0.3 });
    const strong = encode({ content: 's', kind: 'emotional', entities: [], importance: 1.0, emotion: { valence: 1, arousal: 1 } });
    const dt = 30 * 24 * 3600 * 1000;
    const rWeak = retention({ ...weak, lastAccessedAt: now - dt }, now);
    const rStrong = retention({ ...strong, lastAccessedAt: now - dt }, now);
    assert.ok(rWeak < rStrong, `弱(${rWeak}) 应低于 强(${rStrong})`);
    assert.ok(retention({ ...weak, lastAccessedAt: now }, now) > rWeak);
});
test('冷存储模糊化：原文保留在 originalContent', () => {
    const rec = encode({ content: '很久以前的小事', kind: 'episodic', entities: ['猫'], importance: 0.1 });
    rec.weight = 0.01;
    rec.createdAt = Date.now() - 400 * 24 * 3600 * 1000;
    assert.equal(targetLayer(rec, Date.now()), 'cold');
    const blurred = blur(rec);
    assert.equal(blurred.originalContent, '很久以前的小事');
    assert.notEqual(blurred.content, rec.content);
});
test('闭环：写入 → 激活扩散检索 → 巩固 → 衰减 → 持久化重载', async () => {
    const root = join(dir, 'closed-loop');
    const memory = await createMemorySystem({ rootDir: root });
    // 写入：同实体的多条情景 + 一条情绪记忆
    await memory.write({ content: '主人第一次打雪仗，很开心', kind: 'episodic', entities: ['主人', '雪'], importance: 0.5, emotion: { valence: 0.8, arousal: 0.7 } });
    await memory.write({ content: '主人说下雪天怕冷，要穿厚点', kind: 'episodic', entities: ['主人', '雪'], importance: 0.4 });
    await memory.write({ content: '大肥鱼给主人递了暖手宝', kind: 'emotional', entities: ['主人', '暖手宝'], importance: 0.8, emotion: { valence: 0.9, arousal: 0.8, label: '温暖' } });
    // 检索：'雪' 扩散到 主人，命中多条
    const hits = await memory.recall({ cues: ['雪'], limit: 5 });
    assert.ok(hits.length >= 2, `应命中≥2条，实际 ${hits.length}`);
    assert.equal(hits[0].source, 'memory-framework');
    assert.ok(hits[0].activation > 0);
    assert.ok(hits[0].path.length >= 1);
    // 情绪共振：带开心心情检索，情绪记忆应排在前面
    const emoHits = await memory.recall({ cues: ['主人'], emotion: { valence: 0.9, arousal: 0.8 } });
    assert.ok(emoHits.length > 0);
    assert.ok(emoHits.some((h) => h.record.kind === 'emotional'));
    // 巩固：同实体情景被归纳为语义记忆
    const c = await memory.consolidate();
    assert.ok(c.semanticCreated >= 1, `应生成语义记忆，实际 ${c.semanticCreated}`);
    assert.ok(c.edgesAdded >= 1);
    const semantic = memory.gateway.bank.all().filter((r) => r.kind === 'semantic');
    assert.ok(semantic.length >= 1);
    assert.ok(semantic[0].content.includes('主人'));
    // 衰减：新记忆仍在热层，不误伤
    const d = await memory.decay();
    assert.equal(d.demoted, 0);
    const all = memory.gateway.bank.all();
    assert.ok(all.every((r) => r.weight > 0));
    // 持久化 → 重载后可检索（自我连续性）
    await memory.flush();
    const memory2 = await createMemorySystem({ rootDir: root });
    const hits2 = await memory2.recall({ cues: ['雪'] });
    assert.ok(hits2.length >= 2, '重载后应仍可检索（星图+库均已落盘）');
});
test('L4 权限：非自我模型不得写 personality-core 命名空间', async () => {
    const gw = new MemoryGateway({ rootDir: join(dir, 'perm') });
    await assert.rejects(() => gw.write({ content: '偷改人格', kind: 'semantic', entities: [], importance: 1, source: 'personality-core' }, 'some-plugin'), /L4 权限拒绝/);
    // 自我模型自身可写
    const ok = await gw.write({ content: '自我演化', kind: 'semantic', entities: [], importance: 1, source: 'personality-core' }, 'self-model');
    assert.ok(ok.id);
});
test('fish-memory 后备：扫描真实格式库文件并按稀有度打分', async () => {
    const fishDir = join(dir, 'fish-memory');
    await mkdir(fishDir, { recursive: true });
    await writeFile(join(fishDir, 'session-a.json'), JSON.stringify({
        version: 2,
        memories: [
            { id: 'm1', text: '主人喜欢吃火锅', createdAt: new Date().toISOString(), category: 'stable_profile', importance: 0.9, tags: ['火锅'] },
            { id: 'm2', text: '今天陪主人散步', createdAt: new Date().toISOString(), category: 'event', importance: 0.4, tags: [] },
        ],
    }));
    await writeFile(join(fishDir, 'session-b.json'), JSON.stringify({
        version: 2,
        memories: [{ id: 'm3', text: '火锅底料买好了', createdAt: new Date().toISOString(), category: 'event', importance: 0.5, tags: [] }],
    }));
    const adapter = new FishMemoryAdapter({ dataDir: fishDir });
    assert.equal(await adapter.available(), true);
    const hits = await adapter.query({ cues: ['火锅'], limit: 5 });
    assert.equal(hits.length, 2);
    assert.ok(hits.every((h) => h.source === 'fish-memory'));
    assert.ok(hits[0].record.content.includes('火锅'));
    // 稀有度：'火锅' 两个库都有 → 均分；但重要度 0.9 的 stable_profile 应排前
    assert.equal(hits[0].record.id, 'fish:session-a:m1');
    // 未命中线索返回空
    assert.equal((await adapter.query({ cues: ['不存在的词'] })).length, 0);
});
test('星图：ensureNode 幂等、边去重合并', () => {
    const map = new StarMap();
    const a = map.ensureNode('主人', 'entity');
    const a2 = map.ensureNode('主人', 'entity');
    assert.equal(a.id, a2.id);
    map.addEdge(a.id, a.id, 'temporal', 0.5); // 自环被拒
    const b = map.ensureNode('雪', 'concept');
    map.addEdge(a.id, b.id, 'entity', 0.4);
    map.addEdge(a.id, b.id, 'entity', 0.4); // 合并而非重复
    assert.equal(map.export().edges.length, 1);
    assert.ok(map.export().edges[0].strength > 0.4);
});
//# sourceMappingURL=lifecycle.test.js.map