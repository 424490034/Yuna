# 升级回滚演练脚本与清单（08-rollback-drill）

> 范围：IDE worker 引擎升级（worker 产物 / bun / poc 依赖版本）失败时的目录级回滚演练
> 脚本：`scripts/rollback-drill.mjs`，纯逻辑在 `scripts/lib/rollback-drill-core.mjs`
> 状态：脚本、清单与安全边界已交付；真实产物上的 `--apply` 演练需在具备 bun 与构建产物的环境执行
> 日期：2026-11-28

---

## 1. 触发条件

出现以下任一情况且 30 分钟内部定位不到根因，进入回滚流程：

| 编号 | 触发信号 | 判定依据 |
|---|---|---|
| T1 | `verify:worker-staging` 失败 | 7 阶段任一 pass 不成立，或 handshake / native-call / daemon-entry 失败 |
| T2 | bundle 自检失败 | `bundle-ide-tool` 的 ready + ping 自检失败或 120s 超时 |
| T3 | 启动后 worker 不可用 | 日志出现 `CRASHED` / `TIMEOUT` / `IDE worker 启动超时` / ready 帧缺失 |
| T4 | relay 探针失败 | `/ext` 无法连接、`versionMismatch=true`、扩展反复重装仍不匹配 |
| T5 | natives 探测失败 | stderr 出现 `restart omp` / `reinstall`，native-probe 不通过 |
| T6 | 工具链整体不可用 | 读写文件、bash、LSP 等核心工具在真实会话中连续失败，影响主流程 |

判定原则：**先止血再定位**。回滚统一采用“目录替换”，不使用逐文件补丁；只要任一校验点失败即视为回滚路径不可用。

---

## 2. 回滚目标与产物位置

| 目标 | 路径 | 形态 | 说明 |
|---|---|---|---|
| 安装态 IDE 产物 | `resources/ide/` | 目录 | 含 `ide-tool-worker.js`、`engine-version.json`、`node_modules/` |
| 开发态 IDE 产物 | `build/ide/dist/` + `build/ide/vendor/` | 两目录 | `vendor/@oh-my-pi/pi-natives*` 最终映射为 `ide/node_modules` |
| bun | `resources/binaries/<platform>-<arch>/bun[.exe]` + `.bun-version` | 文件 | 平台目录由当前系统决定 |
| poc 依赖版本 | `build/ide-tool-poc/package.json`（`bun.lock` 可选） | 文件 | 引擎版本唯一来源，re-bundle 时写入 staging |
| 版本清单 | `<ide 产物>/engine-version.json` | 文件 | bundle 生成，内容为 `{ "version": "x.y.z" }` |

`resources/ide` 与 `build/ide/dist+vendor` 二选一：安装态回滚整目录，开发态回滚 dist 与 vendor 两个目录，二者必须成对还原，避免 `engine-version.json` 与 natives 来自不同 bundle。

---

## 3. 前置准备：采集升级前备份

```powershell
# 1) 退出应用（含后台 IDE worker）
# 2) 采集当前产物到备份目录（先预演，再加 --apply）
node scripts/rollback-drill.mjs --snapshot --backup D:\backup\ide-<升级前版本>
node scripts/rollback-drill.mjs --snapshot --apply --backup D:\backup\ide-<升级前版本>
```

备份目录结构：

```
D:\backup\ide-<版本>\
├── manifest.json          # schema、模式、platformKey、engine/bun 版本
├── resources-ide\         # install 模式
├── ide-dist\              # staging 模式
├── ide-vendor\            # staging 模式
├── bun\bun.exe + .bun-version
├── poc\package.json + bun.lock
└── reports\               # 回滚/复验报告
```

约束：

- 备份目录非空时必须显式 `--force` 才能覆盖，防止误覆盖唯一可用备份。
- `--snapshot` 不修改任何现有产物，只读源目录并写入备份目录。
- 备份目录不得位于任一回滚目标内部，脚本会拒绝。

---

## 4. 回滚演练 6 步清单

> 默认执行 `node scripts/rollback-drill.mjs --backup <dir>` 为 dry-run，只打印动作与校验点；加 `--apply` 才落盘。

| # | 步骤 | 动作 | 校验点 | 失败处理 |
|---|---|---|---|---|
| 1 | 停止应用 | 人工退出 Yuna 与后台 worker；脚本探测 `yuna` 进程 | 无 `yuna` 进程残留 | 检测到进程则中止，退出码 4 |
| 2 | 还原 IDE 产物 | install 替换 `resources/ide`；staging 成对替换 `build/ide/dist` 与 `build/ide/vendor` | `engine-version.json` 版本号等于期望 | 源缺失则前置阻塞；替换失败记 fail 并出报告 |
| 3 | 还原 bun | 覆盖 `bun[.exe]` 与 `.bun-version` | `bun --version` 等于备份版本 | 同上 |
| 4 | 还原 poc 依赖/版本 | 覆盖 `build/ide-tool-poc/package.json`（`bun.lock` 存在则一并还原） | poc 引擎版本已回退 | 同上 |
| 5 | 重启校验 | 离线执行 worker ready + ping、版本号、bun 版本；可选 `/ext` 探针 | handshake 通过、`/ext` 可连接 | 任一 fail 则整体 FAIL（退出码 3） |
| 6 | 记录结果 | 写入 JSON 报告到 `<backup>/reports/` | 报告含每步状态与校验点 | 报告写入失败视为异常（退出码 1） |

执行命令：

```powershell
# 预演（默认，不落盘）
node scripts/rollback-drill.mjs --backup D:\backup\ide-18.20.2

# 真正回滚
node scripts/rollback-drill.mjs --apply --backup D:\backup\ide-18.20.2

# 应用重启后复验，并补做 relay /ext 探针
node scripts/rollback-drill.mjs --verify-only --backup D:\backup\ide-18.20.2 `
  --relay-url "ws://127.0.0.1:<port>/ext?token=<token>"

# 已确认应用退出、但进程名无法自动识别时（例如 dev 下的 electron）
node scripts/rollback-drill.mjs --apply --backup D:\backup\ide-18.20.2 --assume-stopped
```

---

## 5. 校验点说明

| 校验点 | 实现 | 通过条件 | 备注 |
|---|---|---|---|
| engine-version | 读取 `<ide 产物>/engine-version.json` | 文件存在且 `version` 等于期望值 | 期望值优先级：`--expect-version` > 备份清单 > 回滚后 poc 清单 |
| bun version | 执行 `bun --version` | 输出等于备份 `.bun-version`（或 `--expect-bun`） | `--bun <path>` 可覆盖校验用可执行文件 |
| worker handshake | 临时目录复制 worker 与 natives，spawn bun | 收到 `ready` 帧并 `ping` 收到 `ok` | 不污染 `build/` 与 `resources/`；120s 超时 |
| relay /ext | WebSocket 连接 `/ext` | 连接建立（可选读取首帧版本字段） | 未提供 `--relay-url` 记 `skipped`，不算失败；需应用重启后补验 |

`--relay-url` 只允许 `ws://127.0.0.1` 或 `ws://[::1]`，禁止 `localhost`，避免 DoH/IPv6 解析挂起。token 从应用 relay 启动日志或状态面板获取，禁止写入仓库。

---

## 6. dry-run 输出示例

```text
[rollback-drill] 未发现 resources/ide 或 build/ide/dist，预演按 install 形态展示
[rollback-drill] 动作: rollback（dry-run，不落盘）
[rollback-drill] 仓库: <repo>
[rollback-drill] 平台: win32-x64
[rollback-drill] 目标模式: install
[rollback-drill] 备份: （未提供 --backup，仅预演）
[rollback-drill] 6 步演练：
  1. 停止应用 [stop-app]
     - 人工退出 Yuna 主窗口与后台 IDE worker
     - 脚本检测 yuna 进程，检测到则中止回滚（退出码 4）
     校验: 无 yuna 进程残留
  2. 还原 resources/ide [restore-ide]
     - <backup>\resources-ide -> <repo>\resources\ide
     校验: engine-version.json 版本号与期望一致
  ...
[rollback-drill] 校验点：engine-version / worker handshake / relay /ext / bun version
[rollback-drill] dry-run 完成，未修改任何文件；加上 --apply 才会执行
```

退出码：

| 退出码 | 含义 |
|---|---|
| 0 | 预演完成 / 回滚与校验全部通过 |
| 1 | 未预期异常 |
| 2 | 参数错误 |
| 3 | 回滚完成但校验失败（需人工判断是否再次回滚/升级） |
| 4 | 前置阻塞（应用运行中、备份缺失、平台不一致、备份目录不可写） |

---

## 7. 人工确认点

1. **采集备份前**：确认当前产物是“升级前可用版本”，并记录版本号。
2. **执行 `--apply` 前**：确认应用与后台 worker 已完全退出；若脚本探测到 `yuna` 进程会直接中止。
3. **使用 `--assume-stopped` 前**：仅在 dev 模式进程名不是 `yuna`（如 `electron.exe`）且已人工确认退出时使用，属于显式风险接受。
4. **relay `/ext` 探针**：需人工重启应用、从日志取得 token 后执行；token 不落库、不写入报告。
5. **报告评审**：`overall=fail` 时由值班负责人决定“再次回滚 / 继续升级 / 回退到上一正式包”，不得自动继续发布。
6. **跨平台备份**：脚本拒绝 `platformKey` 不一致的备份；如需跨平台演练，必须单独准备对应平台 bun 与 natives。

---

## 8. 风险与对策

| 风险 | 影响 | 对策 |
|---|---|---|
| 应用未退出导致文件占用 | 目录替换/写 bun 失败 | 步骤 1 进程探测直接中止；Windows 文件锁失败会记 fail 并出报告 |
| `dist` 与 `vendor` 不成对 | worker 版本与 natives 不一致 | 前置检查要求两者同时存在；缺失即阻塞，不执行半套还原 |
| 备份不完整 | 回滚到一半不可用 | 还原前统一 preflight，缺任何必需项则在写入前退出码 4 |
| 备份被误覆盖 | 失去唯一回滚点 | 非空目录需 `--force`；建议备份目录带版本号并只读保存 |
| 报告写入源码目录 | 污染仓库 | 报告路径禁止 `src/`、`.git/`、`docs/`；默认写入 `<backup>/reports/` |
| 回滚后未重新出包 | poc 已回退但 dist 仍是新版本 | 回滚后必须重新执行 `bundle-ide-tool` 并复验；本脚本不自动构建 |
| relay token 过期 | `/ext` 探针误判 | 探针失败先核对 token 与 relay 端口，不直接判定回滚失败 |
| 跨平台二进制混用 | bun/natives 不匹配 | manifest 校验 `platformKey`，不一致直接拒绝 |
| 用户数据被误删 | 会话/配置丢失 | 脚本只操作白名单产物路径，不触碰 `userData`、`docs`、`src`、lock 文件 |

---

## 9. 安全边界

- **只读默认**：不带 `--apply` 时只打印计划，不创建、不删除、不覆盖任何文件。
- **写入白名单**：仅允许 `resources/ide`、`build/ide/dist`、`build/ide/vendor`、`resources/binaries/<platform>-<arch>/bun*`、`build/ide-tool-poc/package.json|bun.lock`；其他路径一律拒绝。
- **不删除用户数据**：不访问 Electron `userData`、浏览器 relay 安装记录、会话、配置与日志。
- **不改源码与依赖锁**：不修改 `src/**`、`docs/**`、`.git/**`、根 `pnpm-lock.yaml`、`package.json`。
- **备份隔离**：备份目录不得位于回滚目标内部；非空目录需 `--force`。
- **平台一致性**：备份 `platformKey` 与当前系统不一致时禁止还原。
- **临时目录**：worker 握手在系统临时目录完成，结束后清理，不写入 `build/` 与 `resources/`。

---

## 10. 记录结果与后续动作

报告示例字段：

```json
{
  "schema": "yuan.rollback-drill.report/1",
  "generatedAt": "2026-11-28T00:00:00.000Z",
  "mode": "apply",
  "targetMode": "install",
  "platformKey": "win32-x64",
  "backupRoot": "D:\\backup\\ide-18.20.2",
  "overall": "pass",
  "steps": [{ "id": "restore-ide", "status": "pass", "detail": "..." }],
  "checkpoints": [{ "id": "worker-handshake", "status": "pass", "actual": "18.20.2" }]
}
```

回滚通过后仍需按顺序执行：

1. `pnpm run bundle-ide-tool`（以回退后的 poc 版本重新出包）。
2. `pnpm verify:worker-staging -- --version <回退版本> --fallback <新版本>`。
3. `pnpm run typecheck`、受影响 Jest、`pnpm run rules:check`。
4. 启动应用，执行 relay `/ext` 探针与核心工具冒烟。
5. 将报告归档到本目录，并在变更记录中登记回滚原因与版本。

---

## 11. 已验证与未验证项

已验证（隔离临时目录，非仓库产物）：

- dry-run 只打印、不落盘；参数错误退出码 2；缺少备份清单退出码 4。
- `--snapshot --apply` 可生成 manifest 与备份目录。
- staging 模式还原可正确回退 `engine-version.json`、`poc/package.json`、`bun.lock`。
- 校验失败时仍写出报告，退出码 3；进程探测可识别运行中的 `yuna.exe` 并中止。

未验证（需真实环境执行）：

- 真实 bun 1.4.x + 19.x/18.x 产物上的 ready + ping 握手。
- 真实 relay `/ext` WebSocket 探针（需应用重启与 token）。
- `resources/ide` 安装态整目录替换的真实演练。
- win32-arm64 与 macOS/Linux 平台的 bun/natives 路径。
- 回滚后重新 bundle 与全量 verify 的闭环（本脚本不自动执行构建）。
