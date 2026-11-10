# Filee 文件转换后台能力 — 实测报告

> 测试日期：2026-11-07
> 上游：KnifeLemon/Filee v2.3.0（MIT）
> 测试环境：Windows 11（win32/x64），国内网络

## 一、实测结论总览

| # | 测试项 | 结果 | 关键数据 |
|---|--------|------|----------|
| 1 | 官方源可达性 | ✅ | SHA256SUMS 直连 1.4s（大文件直连超时，镜像必要） |
| 2 | 镜像回退可用性 | ✅ / ⚠️ | gh-proxy.com 下载 153.3MB 完整（216s）；ghproxy.net **截断返回 9.9MB** |
| 3 | SHA256 校验 | ✅ | 截断文件被正确识别 MISMATCH；完整包 MATCH |
| 4 | tar 解压 | ✅ | 系统 tar.exe 解压 Portable.zip 成功，filee-cli.exe 位于解压根目录 |
| 5 | CLI help/version | ✅ | `filee 2.3.0`；发现 `formats --json` / `presets --json` 原生子命令 |
| 6 | 真实转换 png→webp | ✅ | 双文件批量成功，stdout `ok <源> -> <输出>`，exit 0 |
| 7 | png→pdf / --quality | ✅ | 产物正确 |
| 8 | 错误场景 | ✅ | 不存在文件 exit 2；未知格式 exit 2 且提示 `filee formats` |
| 9 | PDF 三件套 | ✅ | merge-pdf / pdf-split / compress-pdf 预设全部工作 |
| 10 | zip 打包/解压 | ✅ | zip-all / extract 预设工作（`--to zip`/`--to extract` **无效**，已修正） |
| 11 | watch 常驻 | ✅ | 常驻进程正常启动、可终止 |
| 12 | jest 单元测试 | ✅ | 37/37（核心 25 + handler 12） |
| 13 | lint / typecheck / rules:check | ✅ | 全部通过 |

## 二、实测纠正的设计假设（已落码）

### 2.1 CLI 实际接口比 README 文档丰富

`filee help` 实测输出（v2.3.0）：

```
filee convert <files or folders...> --to <format> [options]
filee convert <files or folders...> --preset <preset> [options]
filee watch <folder> --to <format> [options]
filee formats [<format>] [--json]     ← 动态格式清单
filee presets [--json]                ← 动态预设清单（143 个）
filee engines [--json]
filee engines (install | remove) <engine> [--json]
filee help [<command>]
filee version
```

退出码：`0` 全部成功（含跳过）/ `1` 部分失败或取消 / `2` 参数或输入错误 / `3` 无可转换项。

### 2.2 stdout 行格式（解析器实现依据）

```
ok    C:\...\test-a.png -> C:\...\out\test-a.webp
fail  C:\...\bad.png: No engine can do this conversion (png → zzz)
Converted 2 of 2 file(s).
```

`parseConvertResults` 已按此口径实现行级判定（`ok`/`fail` 前缀 + 源路径归属），不再依赖整体退出码。

### 2.3 归档操作走预设而非格式

实测 `--to zip` 返回 `No engine can do this conversion`，`--to extract` 报 `unknown format`。
正确接口是预设：`--preset zip-all`（打包）、`--preset extract`（解压）、`--preset merge-pdf`、
`--preset pdf-split`、`--preset compress-pdf`。`cliArgs.ts` 已全部改为预设语义。

### 2.4 动态格式清单替代静态矩阵

`filee_list_formats` MCP 工具已升级：CLI 已安装时执行 `formats --json` 返回真实矩阵
（含 category / extensions 别名 / writable），解析失败或 CLI 未装时降级内置静态矩阵。

## 三、网络与下载链路实测细节

### 3.1 镜像质量分层（重要）

| 源 | 小文件(SHA256SUMS) | 大文件(153MB) | 结论 |
|----|-------------------|---------------|------|
| github.com 直连 | 1.4s ✅ | 15 分钟超时 ❌ | 仅小文件可靠 |
| ghproxy.net | ✅ | **9.9MB 截断** ❌ | 危险：HTTP 200 但内容不完整 |
| gh-proxy.com | ✅ | 153.3MB 完整 ✅ | 当前可靠 |

ghproxy.net 的截断行为恰好被 SHA256 校验拦截（实测 MISMATCH → 删包 → 走下一镜像重下），
验证了「minBytes 下限 + SHA256SUMS 比对」双层校验的必要性。用户可通过环境变量
`YUNA_FILEE_MIRROR` 注入自建镜像（优先级插入官方源之后）。

### 3.2 下载耗时参考

153.3MB 经 gh-proxy.com 约 216s（≈0.7MB/s）。resilientDownload 内核的断点续传与
无数据超时（idleTimeout 60s × 5 次重试）在此速率下足够。

## 四、单元测试覆盖

| 测试文件 | 用例 | 覆盖点 |
|---------|------|--------|
| `src/main/utils/filee/__tests__/fileeCore.test.ts` | 25 | 资产名全名锁定、下载 URL 镜像序、SHA256SUMS 解析（标准/二进制/非法行）、SHA256 文件校验、`--to`/`--preset` 参数构建（实测口径）、`ok/fail` 行解析（含部分失败与 basename 精确匹配）、formats JSON 解析与降级 |
| `src/main/utils/nodeServer/server/filee/__tests__/handlers.test.ts` | 12 | 9 个 handler 请求响应契约、入参校验拒绝路径、版本常量 |

## 五、遗留事项

1. **engines 引擎安装**：CLI 原生支持 `filee engines install <engine>`（FFmpeg/LibreOffice 等
   可选引擎）。当前设计为 Filee 自管理（首次转换用到时 CLI 自行下载）；后续如需在设置面板
   暴露引擎管理，可经 `engines --json` 读取状态、`engines install/remove` 操作。
2. **watch 产物通知**：watch 任务当前仅记录进程生命周期，产物文件事件未回传任务记录
   （CLI watch 的 stdout 有逐文件 ok 行，后续可解析回填 `task.results`）。
3. **UI 面板**：设置页 UI（本地模型面板范式）留待 UI 阶段，后端端点已就绪。

## 六、IDE 内核 MCP 全链路实测（2026-11-07 补充）

启动 `pnpm run start:debug:ide`（CDP 9223 / nodeServer 13114），全程真实应用内验证：

| 步骤 | 操作 | 结果 |
|------|------|------|
| 1 | nodeServer `/api/filee/cli/status` | `not_installed` → 落位 CLI + `.version` 后 `ready`（source=bundled-download）✅ |
| 2 | nodeServer `/api/filee/convert`（png→webp） | taskId `ft_..._1` → 轮询 `done`，产物 e2e-a.webp 生成 ✅ |
| 3 | `/api/mcp/list-servers` | `builtin.filee` 在注册表（isActive, autoStart=false 符合设计）✅ |
| 4 | `/api/mcp/builtin-set-enabled` 启用 | `{status: connected, toolCount: 13}` ✅ |
| 5 | `/api/mcp/list-tools` | 13 个 `filee_*` 工具含完整 inputSchema（JSON Schema draft-07）✅ |
| 6 | **IDE Agent 真实会话**（glm-5.3-flash） | Agent 经 tool_search 检索到 `mcp__filee_*` 工具并登记 ✅ |
| 7 | Agent 真实调用 `mcp__filee_status` | 返回 ready JSON ✅ |
| 8 | Agent 真实调用 `mcp__filee_convert` | taskId `ft_..._2`，Agent 轮询 `mcp__filee_convert_status` → `done`（1.3s）✅ |
| 9 | 磁盘产物核对 | `e2e-a.pdf`（2781B）生成，任务表状态 `done` 双向一致 ✅ |

**实测备注**：
- 平台前缀缓存机制：tool_search 新登记的 MCP 工具自**下一轮对话**起可调用（首轮检索、次轮执行），
  属预期行为非缺陷。
- 会话级 MCP 挂载为创建时快照：**已存在的旧会话**不会自动获得新启用的 filee 工具（Agent 会
  退化用 shell 直调 CLI，行为仍正确）；**新建会话**才能挂载。
- dev 环境实测发现并修复：启动失败与 `resources/filee/` 无关（对照实验初判有误），真实根因是
  残留 electron 进程占用 inspector 端口 9230 导致 electronmon 崩溃循环；清理进程后带
  resources/filee 亦正常启动。
