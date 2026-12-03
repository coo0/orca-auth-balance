# Orca Balance Windows 维护仓库

独立维护仓库：`https://github.com/coo0/orca-auth-balance`，SSH origin 为 `git@github.com:coo0/orca-auth-balance.git`。这里保存源码、累计补丁、复现工具和非敏感指纹。Balance v0.2.2 与桌面 `1.4.287-balance.win.1` / `win.2` 是已验收的定制维护版本，不能将 v0.2.2 理解为官方公开发布。

文档入口：[开发说明](docs/development.md) · [Orca 升级适配手册](docs/orca-upgrade.md) · [本轮验证记录](VERIFICATION.md)。开发说明列出真实代码链路和权限边界；升级手册用于后续新上游版本，不能当作当前已经通过的兼容声明。

## 结构与版本

- `plugin/`：一份权威的可发布插件目录，完整 ID 为 `coo0.pi-powerline-footer-balance`（publisher `coo0`，manifest ID `pi-powerline-footer-balance`），版本 0.2.2。从原正式来源逐文件原样复制，连同隐藏文件和内嵌 QuickJS；内容 SHA-256 为 `0230f544df4813b6a2ee5e962b6dc63b193280004f3b70b7e2cb39623ada1d89`。
- `patches/`：两版 Orca **累计**补丁，都独立应用在源码提交 `2b532cbb78828706c43415fb5052adddca152c19`（Orca 1.4.287）。不要先应用 win.1 再应用 win.2。Balance 历史补丁以 v0.2.1 提交 `db3ec77b70911a798690f95530b28e08852f6583` 为起点，仅作溯源；日常维护直接编辑 `plugin/`。
- `tools/`：桌面资源打包、带指纹校验的应用及回退、两版离线 bridge 测试、隔离插件安装回退测试。
- `fingerprints/accepted.json`：版本、ZIP、ASAR、QuickJS 和补丁指纹；`win1-files.json`、`win2-files.json` 是已交付资源的逐文件清单。
- `licenses/Orca-MIT.txt`：补丁及工具涉及的上游 Orca MIT 声明。QuickJS 的 MIT 声明位于 `plugin/vendor/LICENSE`，分别包含 quickjs-emscripten 与 QuickJS 的版权及许可，必须随内嵌文件保留。

插件目录内原 README 的“0.2.1”和 `local.*` 安装示例属于历史文字，为保持验收字节没有改写；当前版本、完整插件 ID 及操作步骤以本 README 和 manifest 为准。项目文档不得写进 `plugin/`，否则会改变审批哈希。

原 Android **0.0.73 APK** 继续使用，官方标签 `android-v0.0.73`，源码提交 `3e030a6995190d6cd5ac5dd28f9485a5dd0739a7`。win.1 负责将插件读数桥接到原手机首页用量的 Claude Code 卡片；win.2 在此基础上将周金额固定两位并使用美元前缀，例如 `周 $4.12 / $50.00`，百分比仍按原始精度计算。插件仍为 0.2.2，不需要重做 APK 或配对。

## 环境与复现

本次构建使用 Node **v25.4.0**、pnpm **12.18.0**，由 `.node-version` 和 `package.json` 固定；上游 Orca 声明期望 **Node 24**。这组 pin 记录原构建环境，不表示上游支持范围已改变。迁移验证实际使用 Node v25.4.0；系统默认 pnpm 为 9.15.9，本次没有运行依赖安装或重建桌面，不能使用默认 pnpm 替代构建 pin。

需要提前准备：官方 `https://github.com/stablyai/orca` 的准确基线源码检出、其锁文件对应且已安装的依赖、官方 Orca 1.4.287 Windows x64 资源及 `Orca.exe`。这些材料均放在本仓库外。依赖准备需由维护者单独完成，本仓库工具不自动下载或安装依赖。

在**干净、专用的源码检出**中应用一版补丁（PowerShell；`$repo` 是本仓库绝对路径）：

```powershell
$repo = 'D:/workspace/others/orca-auth-balance'
Set-Location <Orca源码目录>
git checkout --detach 2b532cbb78828706c43415fb5052adddca152c19
git apply --check "$repo/patches/orca-1.4.287-win1.patch"
git apply "$repo/patches/orca-1.4.287-win1.patch"
$env:ORCA_ELECTRON_VITE_TARGET = 'main'
node config/scripts/desktop-build/execution/run-electron-vite-build.mjs
Remove-Item Env:ORCA_ELECTRON_VITE_TARGET
node "$repo/tools/offline-bridge-check.mjs" . "$repo/plugin"
```

构建要求上游工作区包与依赖已按上游说明准备好，输出为源码检出的 `out/main`。win.2 使用另一份干净的同基线检出，替换为 `orca-1.4.287-win2.patch` 和 `offline-bridge-check-win2.mjs`，其余相同。不要对原维护工作区执行 reset、清理或重新应用补丁。

构建候选 payload 的命令如下，输出目录必须不存在。win.1 的资源输入是官方原版；win.2 的资源输入必须是已生成并验过指纹的 win.1，源码输入则是独立应用 win.2 累计补丁并构建后的结果。

```powershell
node "$repo/tools/build-windows-candidate.mjs" <win1源码目录> <官方resources副本> <新win1输出目录> 1.4.287-balance.win.1
node "$repo/tools/build-windows-candidate.mjs" <win2源码目录> <win1-resources副本> <新win2输出目录> 1.4.287-balance.win.2
```

打包脚本复用官方 ASAR 的未变数据、追加重建的 main JS，保留 preload 和原资源，并校验输入及关键输出。它依赖源码检出中的 `@electron/asar`，不会构建插件，也不会修改源码。新构建的字节可能受工具链影响，必须重新生成并验收清单，不得把历史指纹当成任意重建的预期值。

## 插件安装及离线验证

在本仓库根目录只读核对并运行模拟测试：

```powershell
orca plugin inspect ./plugin --json
orca plugin test ./plugin --json
orca plugin check ./plugin --json
```

安装到目标 Orca 时运行 `orca plugin install (Resolve-Path ./plugin).Path`，按 CLI 返回的审批指令核对该内容指纹并授权，再以 `orca plugin list --json` 核对完整 ID、0.2.2 和 `running`。同一完整 ID 的覆盖安装沿用原存储；插件目录必须保留在安装来源路径。迁移本仓库本身不等于改变正式实例的安装来源，本次没有运行安装命令。

离线 bridge 脚本使用模拟上游响应，运行真实插件 worker、源码 RPC/订阅与 Android 卡片选择器，覆盖零值、缺失上限、失败后保留读数、账号隔离、权限边界和清理；win.2 另检验金额两位小数及原始精度百分比。它不使用账号、密钥或真实读数。

如需独立复验插件覆盖安装和回退，额外准备仓库外的准确 v0.2.1 插件目录，运行：

```powershell
node ./tools/offline-plugin-install.mjs <Orca源码目录> <v0.2.1插件目录> ./plugin ./tools/rollback-balance-plugin.mjs
```

此脚本只操作临时模拟 profile，检查同一 ID、配置字节不变和恢复旧 Git 来源，结束时清理临时数据。真实手机验收沿用原 APK、原配对，核对同一轮及下一轮读数、重入快照和回退后的卡片；这属于既有正式验收流程，离线测试不能替代真实显示验收。

## 既有 WIN1 / WIN2 包与回退

已交付 ZIP 保留在原 Orca 工作项及原路径：

- `C:/Users/Administrator/.orca/bots/bot-3/balance-win-handoff/orca-balance-1.4.287-win1.zip`
- `C:/Users/Administrator/.orca/bots/bot-3/balance-win-handoff/orca-balance-1.4.287-win2.zip`

既有包使用包内 `Manage-OrcaBalanceCandidate.ps1`、`files.json`、`payload/`，在**包根目录**运行以下命令（`$resources` 设为目标资源目录；先对带有匹配 `Orca.exe` 的隔离副本执行全过程）：

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File ./Manage-OrcaBalanceCandidate.ps1 -Resources $resources -Mode Verify
# 正式 Apply 或 Rollback 前从托盘正常退出目标 Orca。
powershell -NoProfile -ExecutionPolicy Bypass -File ./Manage-OrcaBalanceCandidate.ps1 -Resources $resources -Mode Apply
powershell -NoProfile -ExecutionPolicy Bypass -File ./Manage-OrcaBalanceCandidate.ps1 -Resources $resources -Mode Verify
powershell -NoProfile -ExecutionPolicy Bypass -File ./Manage-OrcaBalanceCandidate.ps1 -Resources $resources -Mode Rollback
powershell -NoProfile -ExecutionPolicy Bypass -File ./Manage-OrcaBalanceCandidate.ps1 -Resources $resources -Mode Verify
```

安装顺序为官方资源 → win.1（44 个资源，配套插件 0.2.2）→ win.2（仅 ASAR 更新，插件不变）。脚本先核对 EXE、payload 和现有资源指纹，并分别保留 `resources/orca-balance-1.4.287-win1-backup`、`...-win2-backup`。win.2 的 Rollback 恢复 win.1；若要恢复官方版，再使用 win.1 包 Rollback。脚本拒绝修改正在运行的目标实例或未知文件状态。新的自建包可把本仓库 `tools/Manage-OrcaBalanceCandidate.ps1` 复制到生成的 `files.json`、`payload/` 同级后复验；不要直接在 `tools/` 运行，因为该目录没有 payload。

插件回退与桌面资源回退分开：既有 WIN1 包按其自带步骤使用 `Rollback-BalancePlugin.cjs` 恢复保留的 v0.2.1 Git 来源；维护仓库提供等价的源码工具 `node tools/rollback-balance-plugin.mjs <Orca源码目录> <隔离profile的plugins目录>`，检查当前和保留版本的确切哈希后调用上游回退。不要将隔离验证命令指向生产 profile。回退完恢复原路径启动 Orca，并检查同一插件 ID、原配对和运行状态。

## 许可与提交范围

QuickJS 内嵌 `quickjs-emscripten-core` / `@jitl/quickjs-singlefile-mjs-release-sync` 0.32.0，必须随附 `plugin/vendor/LICENSE` 中的两份 MIT 声明。上游 Orca 许可见 `licenses/Orca-MIT.txt`。本迁移没有另行授予插件源码新的许可证。

禁止提交整份 Orca 源码、已安装 ASAR/EXE、APK、ZIP、生产配置、账号与真实读数、配对信息、日志、部署任务、私有邮件、缓存或 node_modules。验证结论见 `VERIFICATION.md`，非敏感指纹见 `fingerprints/`。本仓库未复制原工作区 Git 历史，采用独立 main 起始提交；推送前须检查远端仍无分支历史，不允许 force-push，不创建 PR。
