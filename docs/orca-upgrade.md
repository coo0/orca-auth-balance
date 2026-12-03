# 跟随 Orca 新版本的适配手册

## 适用范围与停止条件

当前已验证的是 Orca **1.4.287** 基线 `2b532cbb78828706c43415fb5052adddca152c19`、Balance **0.2.2**、定制桌面 win.1 / win.2 和原官方 Android **0.0.73**。本手册给出未来新上游版本的操作流程，不声明任何新版本已经兼容。源码入口的当前职责参见 [开发说明](development.md)。

一轮升级必须产生：新官方版本的不可变 commit、适配后的累计补丁、插件是否变更的决定、旧 APK 兼容结果、新资源基线与回退指纹、隔离副本往返验证以及真实两轮刷新验收。任何一项不能确认，应保留当前可用版本和旧包；不可只因补丁无冲突就更新正式实例。

正式实例、生产 profile、现用插件来源、原维护工作区均不作为试验目录。需要访问网络或安装新版本依赖时，另行安排，不把“升级适配”理解为自动覆盖正式应用。

## 1. 固定上游版本，创建隔离检出

下面均为 PowerShell。先为本轮选定清晰的变量；尖括号内容必须替换，构建/交付目录必须在本仓库外且为新目录。

```powershell
$repo = 'D:/workspace/others/orca-auth-balance'
$upstream = '<已有官方Orca Git仓库绝对目录>'
$newTag = '<官方发布标签>'
$newSha = '<从官方标签解析并核对的完整commit>'
$src = '<本轮专用新Orca源码检出目录>'
$baselineInstall = '<官方新版本的隔离安装副本目录>'
$baselineResources = Join-Path $baselineInstall 'resources'
$candidate = '<本轮不存在的候选输出目录>'
$fixtureInstall = '<用于往返验证的另一个安装副本目录>'
$buildId = '<适配后脚本支持的新构建标识>'
```

先核对标签及 commit 来源。若本机没有标签，须在获准联网后从官方上游获取；不要猜标签或把 latest 当作版本号。下面操作只在专用检出执行，不对原修改工作区 reset。

```powershell
git -C $upstream rev-parse "$newTag^{commit}"
git clone --local --no-hardlinks --no-checkout $upstream $src
git -C $src checkout --detach $newSha
git -C $src rev-parse HEAD
git -C $src status --short
```

应看到与 `$newSha` 完全相等且无修改。通过 upstream package.json、锁文件和发布记录确定新 Node/pnpm/Electron 版本；当前本仓库 pin 的 Node 25.4.0、pnpm 12.18.0 只能复现旧环境，上游旧版期望 Node 24。新依赖按新锁文件在隔离检出准备，未经验证不复用旧 node_modules。

## 2. 检查累计补丁并定位变化

对当前 win.2 的累计补丁试检，不要先打 win.1：

```powershell
git -C $src apply --check "$repo/patches/orca-1.4.287-win2.patch"
git -C $src diff 2b532cbb78828706c43415fb5052adddca152c19 $newSha -- src/main/plugins src/main/runtime/rpc/methods/accounts src/shared/plugins/contributions src/shared/rpc-contract/accounts mobile/src/accounts mobile/src/home/tabs
```

`apply --check` 成功后仍要按下一节逐项语义审查；成功不保证协议未改变。失败时先读上下游相同职责文件和调用者，判断是改名、重构、类型变化还是上游已有同等实现。不要对新基线强行忽略空白或大量手工偏移。可在这个专用检出使用 `git apply --3way` 辅助定位，解决冲突后检查未合并项；失败则保留冲突现场比较，不能直接复制旧版整文件覆盖新版。

```powershell
Set-Location $src
git apply --3way "$repo/patches/orca-1.4.287-win2.patch"
git ls-files -u
git diff --check
```

补丁三方应用不支持或上下文不再适用时，按新实现重新接入最小变更。逐项记录变动的文件及理由；不要把上游无关改动、手机私有配置或生成文件混进维护补丁。

## 3. 逐项审查协议及运行语义

| 适配面 | 当前真实入口 | 新版必须核对和处理 |
| --- | --- | --- |
| worker → host 协议 | 插件 `worker.ts` 的 `draw()` / `mobile-reading.ts`；Orca `plugin-worker-env.ts`、`plugin-status-bar-item-contribution.ts`、`plugin-balance-mobile-reading.ts` | 环境标记是否仍能到 worker；`statusBar.update` 是否仍接受结构化字段；strict schema、UUID、有限数字与字段长度是否被保留。宿主不认识字段时不能靠忽略异常伪装成功；按新版 API 协商能力或更新插件版本与兼容范围 |
| 主进程缓存/显示隔离 | `PluginStatusBarState.update()` / `prune()`；`publishBalanceMobileReading()` / `clearBalanceMobileReadings()` | 精确插件 key 和合法槽过滤；结构化读数从 renderer overrides 剥离；revision、禁用、更新和删除清理；缓存不落到生产配置或额外日志 |
| 账号快照/刷新 | `accounts.ts` 的 `ACCOUNT_METHODS` 中 `accounts.list`；`snapshotWithBalanceMobileReadings()` | 新快照是否还有 claude.accounts 与 inactiveClaudeAccounts；合成 ID 不可进入真实账户选择/登录；手机显式 `refreshUsage === true` 才调用同一 `refresh.N`；host-admin 和普通读不得触发 Balance；并发去重、超时和 allSettled 仍有效 |
| 订阅 | `ACCOUNT_SUBSCRIPTION_METHOD`、`onBalanceMobileReadingsChanged()` | mobile caller 判定是否变更；ready/snapshot/end 帧是否仍兼容；并行连接 ID 不相互覆盖；abort、断线、退出页面全部取消监听，重订阅立即有快照并能收到后续变更 |
| Android 解码及卡片 | `decodeAccountsSnapshot()`、`subscribeAccountsSnapshots()`、`selectHomeUsageCards()` / `selectHomeUsageSections()`、`MobileHomeUsageTab.tsx` | 原 0.0.73 解码是否接受新桌面快照；Claude Code 卡片是否继续显示 label/email/limits；原 APK 下拉是否仍走显式刷新。新上游 mobile 源码通过不能替代旧 APK 验收，必要时另用官方 0.0.73 源码副本复验解码/选择器 |
| 金额与错误 | `mobileReading()`、`describeReading()`、`formatWeeklyAmount()` | 保留 pending/ok/failed/stale；0 不当缺失，缺上限不造进度；硬失败不泄露上次账号凭据；美元两位只影响文案，百分比用原始金额，封顶逻辑保持明确 |
| Electron 输出 | 上游 `config/scripts/desktop-build/execution/run-electron-vite-build.mjs`、`electron.vite.config.ts`、`config/electron-vite-target.config.cts` | 新版入口/输出是否仍为 out/main；主进程 chunk 是否改名或移动；preload、native 模块和 runtime 依赖是否需同步；上游 Electron 版本、签名/完整性约束和 fuse 是否允许此资源替换 |

如果上游已有桥接功能，应优先确认是否满足当前数据和权限语义，再缩减补丁。若必须更新插件，不改变 publisher/完整 ID 和账号 UUID，按新版本递增 manifest 并重新 inspect/审批；原 0.2.2 的字节与哈希应能从本仓库旧提交恢复。

## 4. 新官方安装的资源与 fuse 检查

当前 `tools/build-windows-candidate.mjs` **只支持两种固定构建标识**，输入 ASAR 哈希固定为旧官方版与旧 win.1；`Manage-OrcaBalanceCandidate.ps1` 也固定校验 1.4.287 构建标识、EXE 和路径形状。它们对新版本拒绝执行是预期行为，不能只把版本文字改掉就套旧包。

先取得官方新版的完整、隔离安装材料。采集其 EXE、ASAR 与待修改的每个 unpacked 文件基线；不包含真实 profile：

```powershell
Get-FileHash -Algorithm SHA256 (Join-Path $baselineInstall 'Orca.exe')
Get-FileHash -Algorithm SHA256 (Join-Path $baselineResources 'app.asar')
Get-ChildItem (Join-Path $baselineResources 'app.asar.unpacked') -File -Recurse | Get-FileHash -Algorithm SHA256
```

比较官方 ASAR header 中 `out/main` 的 packed/unpacked 属性以及原有 integrity 条目；检查新增 main JS 是否需要落到 `app.asar.unpacked`、是否新增原生模块或改变加载路径。当前工具只覆盖 `.js` 主进程产物，对非 JS 资源、preload、额外 native 依赖或输出结构变化不适用，应显式扩展和测试，不能静默遗漏。不得把旧版 unpacked 目录拼到新版应用中。

检查新版上游 electron-builder 配置及打包工具的 Electron fuse 设置，特别是 ASAR 完整性校验与只从 ASAR 加载相关限制；用该版本已安装的官方 fuse 检查工具核对隔离 EXE 的实际 fuse，而不是只读源码配置。若启用嵌入 ASAR 完整性校验或签名约束，应按上游完整构建/签名流程产出兼容安装包，不能禁用校验、改 EXE 或把旧的追加 ASAR 方式当作通用方案。记录是否具备 Windows 包完整性复现条件；条件不满足就停止发布资源替换包。

通过上述评估后，在本轮分支中更新打包脚本的新构建标识、准确基线白名单、EXE 指纹来源及输出路径约束，并保留旧版支持。应用脚本的备份目录必须按新构建唯一命名。生成**新的** files.json，包含每个修改文件的 before/after、新文件 before=null；不要复用旧清单或覆盖旧 fingerprints。新版本直接以哪个官方资源或候选作为起点必须写明，不能推断它仍需先装旧 win.1。

## 5. 构建与离线复验

先用新上游确定的工具链准备依赖和 workspace 包。若 main 构建入口未变，可执行；入口已改则在交付文档中记下实际新命令：

```powershell
Set-Location $src
$env:ORCA_ELECTRON_VITE_TARGET = 'main'
node config/scripts/desktop-build/execution/run-electron-vite-build.mjs
Remove-Item Env:ORCA_ELECTRON_VITE_TARGET
Set-Location $repo
orca plugin inspect ./plugin --json
orca plugin test ./plugin --json
orca plugin check ./plugin --json
node ./tools/offline-bridge-check-win2.mjs $src ./plugin
node ./tools/build-windows-candidate.mjs $src $baselineResources $candidate $buildId
```

最后一条必须在工具已支持本轮 `$buildId` 后才执行。bridge 若因新版模块路径变化失败，应更新测试到新版真实入口，不能删除权限/零值/失败/清理等断言以求通过。若手机模块变化，额外针对 0.0.73 官方源码解码和选择器验证新快照，必要时让验证脚本显式接受手机源码目录并测试；当前脚本从同一 Orca 检出加载 mobile 文件，单独通过它不足以声明跨 APK 兼容。

需验证的最小行为包括：待刷新状态、余额 0、周 0/0 和 0/正上限、非整数金额的两位文案及未取整比例、缺 used/limit、网络失败保留旧值、鉴权失败、删除与同槽新增、另一插件不可注入、host-admin 不接收桥接或触发刷新、断开后的监听清理。插件存储结构变化时另运行隔离覆盖安装与回退：

```powershell
node ./tools/offline-plugin-install.mjs $src '<已验收旧插件目录>' ./plugin ./tools/rollback-balance-plugin.mjs
```

这个脚本目前固定验证 v0.2.1 → v0.2.2；如升级涉及新旧插件版本，先同步其预期哈希和回退工具，保留旧版用例及对模拟配置字节、旧 Git 来源的断言。

## 6. Windows 副本往返验证

把官方新版完整安装**复制**到 `$fixtureInstall`，保持 `Orca.exe` 与 `resources/` 相邻；不要从生产 profile 复制配置，不启动副本。把本轮适配后的应用脚本放在 `$candidate` 根目录，与新 files.json 和 payload 同级，然后对副本执行：

```powershell
Copy-Item "$repo/tools/Manage-OrcaBalanceCandidate.ps1" (Join-Path $candidate 'Manage-OrcaBalanceCandidate.ps1')
$fixtureResources = Join-Path $fixtureInstall 'resources'
$manager = Join-Path $candidate 'Manage-OrcaBalanceCandidate.ps1'
powershell -NoProfile -ExecutionPolicy Bypass -File $manager -Resources $fixtureResources -Mode Verify
powershell -NoProfile -ExecutionPolicy Bypass -File $manager -Resources $fixtureResources -Mode Apply
powershell -NoProfile -ExecutionPolicy Bypass -File $manager -Resources $fixtureResources -Mode Verify
powershell -NoProfile -ExecutionPolicy Bypass -File $manager -Resources $fixtureResources -Mode Rollback
powershell -NoProfile -ExecutionPolicy Bypass -File $manager -Resources $fixtureResources -Mode Verify
```

检查 baseline → candidate → baseline、每一个 after/before 哈希、所有新文件回退删除、备份未覆盖以及混合/未知状态会拒绝。副本缺官方 unpacked 文件时不能跳过校验。再测重复 Apply/Rollback 的幂等性及错误指纹拒绝。输出的非敏感结论可写 Markdown，原始日志和大资源留在交付工作项，不能提交仓库。

## 7. 安排真实原 APK / 原配对验收

只有副本通过才安排正式窗口。在此之前正常记录当前版本和备份去向，不公开 profile 内容。正常退出目标 Orca，确认该路径进程结束；应用本轮已验收包、按既有完整 ID 安装插件（仅插件改变时），重新启动原路径实例。不会重新配对或更换 0.0.73 APK。

执行并记录经过脱敏的通过/失败结论：

1. 启动后核对唯一预期实例、插件完整 ID、版本、运行状态和应用资源指纹。桌面同一轮刷新后，手机首页 Claude Code 卡片对应账号名、币种、金额、周上限/用量，不能读错账号或显示历史缓存冒充新值。
2. 原手机下拉触发第二轮真实刷新，确认同一 worker 发起新请求并经原订阅更新，未额外开一套计时查询；文案与桌面同轮可对账。第二轮真实值即使未变化，也应由可核对的刷新完成状态确认请求确实发生，不把数值不变当作刷新证明。
3. 离开再回用量页、断开再连原主机，检查初始快照、重新订阅及后续更新。重复几次不累加监听/重复卡片，关页或断线后资源可释放。
4. 以隔离测试账号/模拟接口检查 0、缺项、网络失败及恢复；若真实账号无法产生这些边界，以离线用例佐证并明确标记未实机覆盖，禁止改生产读数制造场景。周小数只改文案，比例不被提前取整。
5. 回退到本轮升级前的资源及插件版本，再核对指纹、运行状态、原配对、真实下一轮读取；保留确认过的回退材料后才决定重新应用候选。

Windows 进程与监听只做只读检查，在维护机本地查看，不提交原始输出。`$targetExe` 为本轮目标 EXE 的绝对路径：

```powershell
$targetExe = '<目标Orca.exe绝对路径>'
$processes = Get-Process -Name Orca -ErrorAction SilentlyContinue | Where-Object { $_.Path -eq $targetExe }
$processes | Select-Object Id, Path, StartTime
Get-NetTCPConnection -State Listen -ErrorAction SilentlyContinue | Where-Object { $_.OwningProcess -in $processes.Id } | Select-Object LocalAddress, LocalPort, OwningProcess
```

与升级前的本机记录比较预期监听，确认没有旧实例、额外桥接端口或未释放的第二套服务。Electron 有合法子进程，不把所有同名进程数量简单当成实例数量；结合 EXE 路径、主进程命令行及监听所有者判断。需要更多权限读取时记录无法确认，不通过杀进程或重装来掩盖不确定性。

## 8. 生成新版补丁与交付记录

在干净新基线上完成适配后，将本轮源码改动全部纳入差异（包含新增文件，不含 build、node_modules 和日志），生成相对 `$newSha` 的**累计补丁**。以下示例在专用检出中先暂存明确的适配文件；`<本轮真实文件列表>` 由审查结果替换，不使用 `git add .`。

```powershell
Set-Location $src
git add -- <本轮真实文件列表>
git diff --cached --check
$newPatch = Join-Path $repo 'patches/<新上游版本>-balance-win.patch'
git diff --cached --binary "--output=$newPatch" $newSha -- <本轮真实文件列表>
```

在另一份同 `$newSha` 的干净隔离检出上重新 `git apply --check`、apply 并跑离线链路；避免只验证已有修改的工作树。输出补丁前确认源码 HEAD 未混入无关提交，补丁不依赖新基线之外的隐含改动。

新增兼容矩阵和该版本的 fingerprints 文件：官方标签/完整 commit、Node/pnpm/Electron、插件完整 ID/版本/内容哈希、补丁 SHA-256、官方 EXE/ASAR 与每个 unpacked 文件 before、候选 after、APK 标签/源码版本、ZIP SHA-256、真实验收与回退结果。对 Electron fuse/签名的评估以及未经验证的范围也要写明。不要覆写本仓库既有 accepted.json 的历史事实；插件变更应同步 manifest、测试和审批哈希。

交付 ZIP、ASAR、官方安装资源、构建源码副本和原始验证日志留在新 Orca 工作项，仓库只提交源码、补丁、工具、文档及非敏感指纹。检查暂存树、空文件、意外路径和凭据后创建正常提交，按已授权的远端流程推送；上游存在历史时先协调，不 force-push，不自动创建 PR。
