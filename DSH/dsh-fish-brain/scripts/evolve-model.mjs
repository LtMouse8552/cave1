/**
 * 模型演进：从记忆库生成 fish-mind-glm4 模型（ollama create）
 *
 * 学习链路（记忆 → 模型）：
 *   1. exportTrainingData() 已导出 emotion.jsonl / persona.jsonl（情绪与人格 SFT 数据）
 *   2. 本脚本把"身份记忆 + 最新日记"注入 Modelfile 模板 → ollama create fish-mind-glm4
 *      —— 系统提示词级演进：无需重训，人格与记忆随人生自然生长
 *   3. 真正的权重微调（LoRA）路径：见 train/README.md（unsloth/llama.cpp，Q4_0 9B 可本机跑）
 *
 * 运行：node scripts/evolve-model.mjs
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { readFileSync } from 'node:fs';

const DSH = process.env.DSH_HOME || 'D:/LtFish/.dsh';
const here = path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'));
const template = readFileSync(path.join(here, '..', 'train', 'Modelfile.template'), 'utf-8');

function readJson(file) {
  try { return JSON.parse(fs.readFileSync(file, 'utf-8')); } catch { return []; }
}

// 身份记忆 = 语义记忆（不含日记）；日记 = 最新一篇
const sem = readJson(path.join(DSH, 'memory', 'warm.json'))
  .concat(readJson(path.join(DSH, 'memory', 'hot.json')))
  .filter((r) => r.kind === 'semantic' && r.source !== 'diary')
  .slice(-6);
const diaryFiles = fs.existsSync(path.join(DSH, 'memory', 'warm.json')) ? [] : [];
const all = readJson(path.join(DSH, 'memory', 'warm.json')).concat(readJson(path.join(DSH, 'memory', 'hot.json')), readJson(path.join(DSH, 'memory', 'cold.json')));
const diary = all.filter((r) => r.source === 'diary').sort((a, b) => b.createdAt - a.createdAt)[0];

const identity = sem.length ? '关于主人的长期事实：\n' + sem.map((r) => '- ' + r.content.slice(0, 50)).join('\n') : '';
const diaryText = diary ? '最近的日记：\n' + diary.content.slice(0, 300) : '';

const modelfile = template
  .replace('{{FISH_IDENTITY}}', identity)
  .replace('{{FISH_DIARY}}', diaryText);

const out = path.join(DSH, 'fish-brain', 'Modelfile');
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, modelfile, 'utf-8');
console.log('Modelfile 已生成:', out);

try {
  execFileSync('ollama', ['create', 'fish-mind-glm4', '-f', out], { stdio: 'inherit' });
  console.log('✅ fish-mind-glm4 模型已创建（记忆已固化进人格）');
  console.log('   后续把 FISH_BRAIN_MODEL=fish-mind-glm4 即可让大脑器官用上新模型');
} catch (e) {
  console.error('ollama create 失败（ollama CLI 不在 PATH？）:', e.message);
  process.exit(1);
}
