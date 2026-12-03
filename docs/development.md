# 开发说明

## 当前已验证组合

| 组件 | 版本或基线 | 作用 |
| --- | --- | --- |
| Balance | 0.2.2，完整 ID `coo0.pi-powerline-footer-balance` | 本仓库 `plugin/` 的原字节插件；定制维护版本，非官方公开发布声明 |
| 插件旧基线 | `db3ec77b70911a798690f95530b28e08852f6583`，v0.2.1 | `patches/balance-0.2.2.patch` 的起点 |
| Orca 桌面源码 | `2b532cbb78828706c43415fb5052adddca152c19`，1.4.287 | 两份桌面累计补丁的共同起点 |
| 桌面 win.1 | `patches/orca-1.4.287-win1.patch` | 结构化读数、主进程桥接、手机订阅与显式刷新 |
| 桌面 win.2 | `patches/orca-1.4.287-win2.patch` | 含 win.1 全部行为，加周金额 `$` 前缀和两位小数 |
| 原官方 Android | APK 0.0.73；标签 `android-v0.0.73`，源码 `3e030a6995190d6cd5ac5dd28f9485a5dd0739a7` | 使用既有 Claude Code 卡片，不重做 APK、不重新配对 |

两份 Orca 补丁不能叠加应用。源码 win.2 从官方基线独立应用；**资源安装**的 win.2 则以 win.1 的已验收 ASAR 为输入。源码基线与资源升级顺序是两个不同概念。历史交付文件和精确 SHA-256 见根 README 与 `fingerprints/accepted.json`，逐资源记录在 `win1-files.json` / `win2-files.json`。

## 布局与入口

以下 `src/main/...`、`src/shared/...`、`mobile/...` 均相对于仓库外的 Orca 源码检出；本仓库只存补丁，不存整份 Orca。

| 本仓库文件 | 职责与实际入口 |
| --- | --- |
| `plugin/orca-plugin.json` | publisher、ID、trusted-worker 权限、8 个 `refresh.N` 命令、8 个 `balance-N` 状态栏项和设置面板 |
| `plugin/src/worker.ts` | 默认导出 `activate()`、`deactivate()`；内部 `poll()`、`refresh()`、`refreshSlot()`、`draw()`、`schedule()`、`commit()` 负责刷新、并发去重、渲染、定时与持久化 |
| `plugin/src/balance.ts` | `queryBalance()` 及余额查询、基础地址规范化、`Reading` 状态 |
| `plugin/src/usage.ts` | `queryUsage()`、`footer()`、`statusLine()`，请求与脚本提取、模板和文字限制 |
| `plugin/src/protocol.ts` | `Account`、保存/预览约定、`sub2apiScript`、预设升级等 |
| `plugin/src/mobile-reading.ts` | `mobileReading()` 将一次 Reading 转成结构化手机读数 |
| `plugin/src/sandbox.mjs`、`vendor/quickjs.mjs` | 真实 QuickJS/Wasm 的限额脚本运行环境；许可随 `vendor/LICENSE` 保留 |
| `plugin/src/panel.tsx`、`panel.check.ts` | 设置与试查交互，以及 empty/configured 面板复验夹具 |
| `plugin/src/*.test.*` | 模拟主机、HTTP、secrets，覆盖存储、错误、隔离及脚本边界 |
| `tools/offline-bridge-check*.mjs` | 真实 worker + 源码主进程/RPC + 官方手机解码/选择器，分别断言两版文案 |
| `tools/offline-plugin-install.mjs`、`rollback-balance-plugin.mjs` | 临时 profile 安装更新回退与确切哈希校验，源码动态加载，不内嵌整份上游构建产物 |
| `tools/build-windows-candidate.mjs` | 以核对过指纹的资源为输入，把源码 `out/main` 的 JS 追加/覆盖到候选资源 |

## 刷新到手机的真实链路

1. `activate()` 从 `storage.get('accounts')` 读取账号，为每个槽注册 `refresh.1` 至 `refresh.8`。点击状态栏、定时器或主进程手机显式刷新命令最终都调用同一个 `refreshSlot()` → `refresh()` → `poll()`。`pending` WeakMap 以账号对象去重；请求返回前后检查 `accounts.includes(account)`，旧账号的迟到响应不能写到已删除或替换后的账号。
2. `poll()` 以账号 UUID 在 secrets 中读取凭据，确认凭据绑定的 baseUrl 相同，然后运行 `queryBalance()` 或 `queryUsage()`。`draw()` 生成桌面显示，调用 `orca.host.call('statusBar.update', update)`。当 worker 环境 `ORCA_BALANCE_MOBILE_BRIDGE === '1'` 时，update 另带 `balanceMobile`；未启用时只发桌面字段，兼容旧宿主。
3. Orca `src/main/plugins/workers/parent-process/plugin-worker-env.ts` 的 `pluginWorkerEnv()` 提供该环境标记。`src/shared/plugins/contributions/plugin-status-bar-item-contribution.ts` 将结构化字段加入 patch schema，字段定义在同目录的 `plugin-balance-mobile-reading.ts`：`balanceMobileReadingSchema` 和 `balancePluginKey`。
4. `src/main/plugins/status-bar/plugin-status-bar-state.ts` 的 `PluginStatusBarState.update()` 将 `balanceMobile` 与桌面 `display` 分开。只有完整插件 key 精确匹配才发布桥接读数，结构化字段不会出现在给桌面 renderer 的 overrides 中。revision 改变或 `prune()` 清理插件时清空缓存；不可见或显式 null 的槽清除读数。
5. `src/main/plugins/status-bar/plugin-balance-mobile-readings.ts` 的 `publishBalanceMobileReading()` 仅接受 `balance-1` 至 `balance-8`。`snapshotWithBalanceMobileReadings()` 把缓存投影进 `snapshot.claude.accounts` 和 `rateLimits.inactiveClaudeAccounts`；手机账号 ID 为 `orca-balance:<原账号UUID>`，不是上游可切换或登录的托管账号。`onBalanceMobileReadingsChanged()` 提供订阅通知。
6. `src/main/runtime/rpc/methods/accounts/account-subscription-method.ts` 的 `ACCOUNT_SUBSCRIPTION_METHOD` 实现 `accounts.subscribe`。只有 `callerScope.kind === 'mobile'` 才投影 Balance 读数和注册桥接监听；桌面 host-admin 收到原快照。`ready` 后推送 `snapshot`，序号与连接共同区分 subscription ID，abort/finally 会释放 runtime 和桥接监听、配对设备 viewer。
7. `src/main/runtime/rpc/methods/accounts/accounts.ts` 的 `ACCOUNT_METHODS` 中 `accounts.list` 对**手机且明确传入 `refreshUsage: true`** 的请求，通过 `getPluginServiceForRpc()` 和 `balanceMobileRefreshCommands()` 调用该插件的同一 `refresh.N` 命令；使用 `Promise.allSettled` 和 10 秒等待边界。默认读取、host-admin 显式读、重订阅本身不会主动强制刷新 Balance。
8. 官方手机 `mobile/src/accounts/accounts-snapshot-stream.ts` 的 `subscribeAccountsSnapshots()` 接收流，`accounts-snapshot.ts` 的 `decodeAccountsSnapshot()` 解码；`mobile/src/home/tabs/home-usage-cards.ts` 的 `selectHomeUsageCards()` / `selectHomeUsageSections()` 生成 Claude Code 卡片。`MobileHomeUsageTab.tsx` 下拉刷新请求 `accounts.list({ refreshUsage: true, displayedAccounts })`。这是使用旧 APK 的关键兼容入口。

```mermaid
flowchart LR
  A[插件 refresh.N / poll] --> B[draw: statusBar.update + balanceMobile]
  B --> C[PluginStatusBarState.update]
  C --> D[主进程 readings 缓存]
  D --> E[手机 accounts.subscribe / accounts.list]
  E --> F[decodeAccountsSnapshot]
  F --> G[selectHomeUsageSections: Claude Code 卡片]
  G -->|下拉明确 refreshUsage=true| A
```

## 数据语义和权限边界

`mobileReading()` 只输出 UUID、受限 label、`pending/ok/failed/stale`、可选 checkedAt、有限金额及币种、可选周用量/上限。Sub2API 原预设用 `used/total`，其他脚本从 `weeklyUsed/weeklyLimit` 提取周读数。不能把密钥、API 地址、原响应或错误堆栈加到结构化字段。schema 使用 strictObject 校验 UUID、长度/控制字符、有限数值和三字母币种。

零值不等于缺失：代码使用 `!== undefined`，余额 0 和已用 0 必须保留。只有周 used 存在且非负、limit 存在且大于 0 才产生进度，`Math.min(100, used / limit * 100)`；缺失或 0 上限不造进度，不把缺失数字补 0。win.2 的 `formatWeeklyAmount()` 只用 `toFixed(2)` 格式化文案，USD 前置 `$`；`usedPercent` 使用未取整的原数，例如 `4.123456 / 50 * 100`。

可重试网络错误时 `poll()` 保留本账号 `lastSuccess`，标记 stale 并显示上次读数；无旧值或硬失败显示 failed。改密钥/地址、替换/删除账号会使旧缓存和迟到响应失效。账号名变更不应改变 UUID；同槽位复用不能让旧 UUID 的请求复活。桌面槽索引只是显示位置，secrets 隔离和手机身份以 UUID 为准。

桥接的权限边界是：精确 Balance plugin key、合法槽位、schema 过滤、只向 mobile caller 投影、通过宿主命令服务刷新、订阅退出时清理。手机读取不等于给手机 storage/secrets 管理能力。不要将合成 `orca-balance:*` ID 纳入真实账户控制器的选择、登录或删除流程。

## 开发和验证命令

先准备 Node v25.4.0、pnpm 12.18.0 和符合上游锁文件的离线依赖。上游期望 Node 24，当前 pin 是已用构建环境；Node 24 适配应另外验证。本项目根 package.json 无运行时依赖，不需要在这里运行 install。

```powershell
$repo = 'D:/workspace/others/orca-auth-balance'
$orca = '<专用Orca源码绝对目录>'
Set-Location $repo
node --version
pnpm --version # 构建须为 12.18.0，不要用系统 9.15.9 代替
orca plugin inspect ./plugin --json
orca plugin test ./plugin --json
orca plugin check ./plugin --json
```

inspect 应核对完整 ID、版本与内容哈希；修改源码后预期哈希会变，需重新测试及审批，不能沿用旧哈希。不要为了消除插件 README 的历史文字而改变已验收副本；未来功能修改与版本变更一起评审。

以 win.2 为例，在**干净的专用 Orca 检出**应用源码补丁并只构建 main：

```powershell
Set-Location $orca
git checkout --detach 2b532cbb78828706c43415fb5052adddca152c19
git apply --check "$repo/patches/orca-1.4.287-win2.patch"
git apply "$repo/patches/orca-1.4.287-win2.patch"
$env:ORCA_ELECTRON_VITE_TARGET = 'main'
node config/scripts/desktop-build/execution/run-electron-vite-build.mjs
Remove-Item Env:ORCA_ELECTRON_VITE_TARGET
node "$repo/tools/offline-bridge-check-win2.mjs" $orca "$repo/plugin"
```

win.1 换补丁和 bridge 脚本。若直接在已有补丁的原检出再 apply，会报已存在或上下文冲突，应使用干净副本，不要 reset 原工作区。使用现有外部依赖时，Windows PowerShell 可设置 `$env:NODE_PATH = '<已安装依赖的Orca检出>/node_modules'` 后运行，完成后移除；这不替代上游工作区包的构建准备。

```powershell
$oldPlugin = '<准确v0.2.1插件绝对目录>'
Set-Location $repo
node ./tools/offline-plugin-install.mjs $orca $oldPlugin ./plugin ./tools/rollback-balance-plugin.mjs
node ./tools/build-windows-candidate.mjs $orca '<win1-resources副本>' '<不存在的win2输出目录>' 1.4.287-balance.win.2
```

安装回退验证自动使用临时 profile 并清理。桌面 payload 必须在隔离资源副本上做 Verify/Apply/Verify/Rollback/Verify，参见根 README 和 [升级适配手册](orca-upgrade.md)。迁移本身已经验证插件 22 项测试、两版 bridge、两份补丁独立适用及插件回退；本轮没有重新构建桌面，也没有重复手机生产验收。

## 开发交付

一项功能变更应同时说明插件版本、Orca 源码基线、选用的累计补丁、官方 Android APK 兼容范围与离线/真实验收结果。插件 hash 与桌面 ASAR hash 分开记录。新包不能覆盖旧包，不修改原正式安装来源；通过独立路径交付后由维护者安排安装窗口。提交前检查暂存树没有账号、真实读数、profile、日志、整份上游源码、构建资源或 node_modules，许可和模拟夹具应保留。
