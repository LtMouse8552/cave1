# 模型学习：记忆与情绪的训练链路

## 数据面（已实现，随记忆库自动生长）
每日离线学习循环导出到 `$DSH_HOME/fish-brain/dataset/`：
- **emotion.jsonl** —— 情绪微调集：`{ text, labels: { valence, arousal, label } }`
  （来源：情绪记忆，模型学习的目标是让 9B 的情绪标注从 few-shot 变成本能）
- **persona.jsonl** —— 人格 SFT 集：`{ instruction, input, output }`
  （来源：语义记忆 → 大肥鱼口吻复述，保持记忆与口吻的一致性）

## 提示词级演进（零训练，立即可用）
`scripts/evolve-model.mjs`：把身份记忆 + 最新日记注入 Modelfile 模板 →
`ollama create fish-mind-glm4`。人格随人生生长，无需重训。
设环境变量 `FISH_BRAIN_MODEL=fish-mind-glm4` 即切换。

## 权重微调（LoRA，数据齐后启用）
9B Q4_0 本机可跑（16G+ 显存或分页）：
1. 把 `emotion.jsonl` 转 alpaca 格式（任务=情绪三分类回归）
2. unsloth（推荐）：`FastLanguageModel.from_pretrained("glm-4-9b-chat")`，
   LoRA r=16，epochs 3，lr 2e-4；导出 `adapter.gguf`
3. `ollama create fish-mind-glm4-lora -f Modelfile`（Modelfile 里加 `ADAPTER ./adapter.gguf`）
4. A/B：`FISH_BRAIN_MODEL` 切换新旧模型，对比 `dsh-fish-mind` 仪表盘的检索命中与情绪标签分布
