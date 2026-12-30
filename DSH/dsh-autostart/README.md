# dsh-autostart

DeepSeek Harness（DSH）开机自启动管理插件。DSH 每次启动时，确保 Windows「启动」文件夹里的三个启动项就位：DSH 本体、SnowLuma、qq-bridge。幂等、可配置、不碰用户手写的启动项。

## 它做了什么

| 启动项 | 文件 | 行为 |
|---|---|---|
| DSH 本体 | `dsh-app-autostart.bat` | `start "" "D:\DSH\DeepSeek Harness.exe"` |
| SnowLuma | `snowluma-autostart.bat` | 最小化窗口 `node index.mjs` |
| qq-bridge | `qq-bridge-autostart.bat` | 最小化窗口跑 `start.bat`（自带守护重连） |

安全设计：

- 只覆盖带 `managed by dsh-autostart plugin` 标记头的文件；用户自己写的启动项一律跳过（诊断日志记 `skipped-foreign`）。
- 只写启动项、不立即拉起进程——避免双实例（端口冲突 / 锁文件报错）。
- 每次执行写诊断日志到 `%TEMP%\dsh-autostart-plugin.log`（环境变量 `DSH_AUTOSTART_DIAG` 可改路径，设为空关闭）。

## 按项选择是否自启

设置页「自启动管理」里每个启动项都有「启用 / 停用」按钮，可自由选择哪个功能开机自启：

- **启用**：立即在启动文件夹写入（或恢复）该启动项；
- **停用**：立即从启动文件夹移除由本插件托管的启动项（非本插件托管的同名文件不碰）。

开关状态持久化在插件根目录 `state.json`（形如 `{ "snowluma": true }`，只记停用项；环境变量 `DSH_AUTOSTART_STATE` 可改路径），并叠加在宿主配置的 `ensureXxx` 之上——两者任一为停用即不确保。DSH 每次启动时也会按开关状态同步启动文件夹（停用的项保持移除）。配置文件里的 `ensureXxx` 开关仍然有效，适合作为部署时的默认值。

## 插件结构（DSH bundle 规范）

```
dsh-autostart/
├── package.json       # dsh.bundle.patch —— bundle 清单（官方规范：package.json 是唯一 manifest）
├── cordis.patch.yml   # bundle 被挂载时插入组合树的插件行
└── lib/index.js       # 宿主半入口：name / inject / Config / apply
```

三个文件各自的职责：

1. **package.json** 的 `dsh.bundle.patch` 字段让这个包成为可安装 bundle；`main` 指向宿主半入口。
2. **cordis.patch.yml** 是 patch 条目的 YAML 数组，`- insert:` 里每行插件 `{ id, name, config }`。
   **`id` 必须等于设置命名空间名**（DSH 0.2.0 的 settings 命名空间由「entry id + 插件导出的 Config」推导，不同名则命名空间不可写）。
3. **lib/index.js** 导出四样：
   - `name`（插件名）、`inject`（依赖的服务，如 `['settings']`）
   - `Config`（Schemastery schema；要出现在 settings 命名空间里，至少一个字段带 `.extra('volatile', true)`）
   - `apply(ctx, config)`（装配钩子；cordis 约定第二参数是按 schema 解析好默认值的配置）

## 怎么接入 DSH（本次实测的两条路）

### 方式一：官方 CLI（推荐）

```sh
dsh plugin --profile <profile名> add D:\LtFish\dsh-autostart
```

CLI 会在 profile 目录里跑 pnpm：把包以 `link:` 装进 `profiles/<profile>/node_modules`，并把包名追加进 `package.json` 的 `dsh.profile.bundles` 数组。**装完必须重启 DSH**（bundle 层在启动时组合，进程内会缓存 manifest）。

- web profile（`dsh web` 用户）：`--profile web`
- 桌面版（Electron）：`--profile desktop`。注意桌面版 profile 由 Electron 应用独占管理，`dsh --profile desktop --dump-config` 会拒绝（`profile "desktop" is managed exclusively by the Electron application`），但 `plugin add` 可用。

### 方式二：手动注册（等效，本次桌面版即如此）

1. 编辑 `~/.dsh/profiles/<profile>/package.json`：
   - `dependencies` 加 `"dsh-autostart": "link:D:/LtFish/dsh-autostart"`
   - `dsh.profile.bundles` 数组加 `"dsh-autostart"`
2. 建 junction（Node 从 junction 的 realpath 解析依赖，见下方"踩坑"）：
   ```bat
   mklink /J "%USERPROFILE%\.dsh\profiles\desktop\node_modules\dsh-autostart" "D:\LtFish\dsh-autostart"
   ```
3. 重启 DSH。

### 验证装好了

- `%TEMP%\dsh-autostart-plugin.log` 出现 `apply done: {...}` —— 插件被加载并执行；
- 启动文件夹（`%APPDATA%\Microsoft\Windows\Start Menu\Programs\Startup`）出现 `dsh-app-autostart.bat`；
- DSH 运行中用 settings 探针查 `settings/describe`，命名空间清单里出现 `dsh-autostart`。

### 踩过的坑（Windows + 桌面版实测）

1. **依赖解析走 realpath**：插件被 junction 进 profile 的 node_modules，但 Node ESM 默认按 realpath（`D:\LtFish\dsh-autostart`）解析 `import '@deepseek-ai/schemastery'`，从 D 盘一路向上找不到 → 插件**静默加载失败**（DSH 不报错、命名空间不出现、无诊断日志）。修法：给插件目录挂上依赖
   ```bat
   mklink /J "D:\LtFish\dsh-autostart\node_modules\@deepseek-ai\schemastery" "D:\LtFish\qq-bridge\node_modules\@deepseek-ai\schemastery"
   ```
   （或在插件目录 `npm install @deepseek-ai/schemastery` 装一份实体。）
   同盘的 `.dsh\plugins\` 下不受此影响——宿主对那里的插件有自己的解析链。
2. **`Config` 必须有 volatile 字段**：`.extra('volatile', true)`，否则命名空间只读（DSH 0.2.0 的判定规则）。不要用 `.volatile()` 语法糖——钉住版本的 schemastery 可能没有该方法。
3. **不要调 `ctx.settings.register()`**：0.2.0 已删除，调了直接抛 TypeError。
4. **entry id ≠ 包名**：patch 里的 `id` 是命名空间名，`name` 才是包名，两者职责不同。

### 卸载

```sh
dsh plugin --profile desktop remove dsh-autostart   # 或手动删 package.json 两处 + junction
```
重启 DSH 后插件停止写入；已生成的启动项文件保留（手动删除即可）。
