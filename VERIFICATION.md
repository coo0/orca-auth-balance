# 本地迁移验证记录

本次在 Windows `DESKTOP-CUMIUJE` 将维护项目迁移到 `D:/workspace/others/orca-auth-balance`，没有安装、重启或改动正式 Orca、现用插件目录、用户配置或原交付包。

| 验证 | 结果 |
| --- | --- |
| 插件字节比较 | 与 `balance-win-handoff/delivery-materials/plugin` 及 `install-win1/package/plugin` 逐文件一致，包含隐藏文件 |
| `orca plugin inspect ./plugin --json` | valid，完整 ID `coo0.pi-powerline-footer-balance`，版本 0.2.2，19 个内容文件，952502 bytes |
| 内容指纹 | `0230f544df4813b6a2ee5e962b6dc63b193280004f3b70b7e2cb39623ada1d89`，与验收版本一致 |
| `orca plugin test ./plugin --json` | 22 项通过，0 失败，使用模拟 HTTP 和真实 QuickJS/Wasm |
| `orca plugin check ./plugin --json` | empty/configured 两种面板场景通过，无 issues/warnings |
| win.1 源码补丁 | 在临时、干净的准确 Orca 基线检出上独立 `git apply --check` 与 `git apply` 成功 |
| win.2 源码补丁 | 在另一临时、干净的同基线检出上独立 `git apply --check` 与 `git apply` 成功 |
| win.1 bridge | 已应用 win.1 补丁的源码 + 迁移插件 + `offline-bridge-check.mjs`：PASS |
| win.2 bridge | 已应用 win.2 补丁的源码 + 迁移插件 + `offline-bridge-check-win2.mjs`：PASS |
| 现有源码 bridge | 原有已修改 Orca 源码只读加载 + 迁移插件 + win.2 脚本：PASS |
| 插件隔离安装/回退 | 临时 profile 从精确 v0.2.1 更新至迁移插件，再用源码回退工具恢复；同一 ID、旧哈希、Git 来源及模拟配置字节一致 |
| QuickJS 许可 | `plugin/vendor/LICENSE` 中保留 quickjs-emscripten 和 QuickJS 两份 MIT 声明，文件及 bundle 哈希记录在 accepted.json |
| 工具链 | 验证使用 Node v25.4.0；构建 pin 为 pnpm 12.18.0；系统默认 pnpm 9.15.9 未用于安装或构建 |

补丁验证和 bridge 使用仓库外的临时源码检出及本机原有依赖；未联网安装依赖或下载构建材料。初次直接在原有已打补丁工作树上执行 `git apply --check` 会因补丁已存在而失败，随后改用两个准确基线的干净临时检出，独立验证均通过。临时检出中的依赖解析通过 `NODE_PATH` 指向已安装依赖；该问题与补丁适用性无关。

本轮未重建桌面 ASAR，未重新运行正式实例或手机真实账号验收；`fingerprints/` 是原有已验收交付的非敏感记录。原正式 Windows 及 Android 0.0.73 的验收结果沿用协调方已确认的信息。

已检查提交内容不含完整 Orca 源码、安装资源、APK/ZIP、日志、缓存、node_modules、生产账号或配对数据。测试中出现的 `.invalid`、`.test` 地址和 `synthetic-private-key` 等为测试夹具，不是真实凭据。保留插件历史 README 字节，并在根 README 解释其旧版本号和旧 local ID 示例。

已补齐 `docs/development.md` 与 `docs/orca-upgrade.md`，README 已提供入口；文档所述函数及上游路径已逐项对照源码，明确当前已验收组合与未来升级流程。所有维护 `.mjs` 工具通过 `node --check`；新增文档和工具的暂存差异空白检查通过。完整暂存差异中的补丁上下文空格、原样保留 QuickJS/Wasm 字符串内空白，以及上游许可 CRLF 被 Git 默认规则提示；这些均为原材料字节，未为消除提示改写。

Git 使用本机已配置的提交身份，不覆盖身份配置。远端发布使用协调方另行授权的已有 SSH 凭据，先核对远端无分支历史再普通推送 main；GitHub CLI 未登录的限制未被绕过，未调用 gh 写入、未 force-push、未创建 PR。最终提交号与远端核对结果以交付回报为准。
