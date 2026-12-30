// 兼容 shim：总线/器官/闭环已迁至 dsh-cognitive-core（中枢与记忆分离）。
// 保留此文件是为了不破坏既有导入方（dsh-fish-brain 的动态导入、fish-mind 仪表盘的 /api/loop）。
// 新代码请直接从 'dsh-cognitive-core/lib/index.js' 导入。
export {
  ROLES,
  registerOrgan,
  organEmit,
  healthCheck,
  extractCues,
  runClosedLoop,
} from 'dsh-cognitive-core/lib/index.js';
