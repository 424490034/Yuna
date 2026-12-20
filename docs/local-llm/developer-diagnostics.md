# 本地 LLM 开发者诊断指南

> 面向 Yuna 主进程与外部引擎模块的开发者、发布维护者。本文中的故障码、诊断详情、路径、日志与令牌均不得展示给普通用户。

## 1. 用户可见面与开发者信息的边界

普通用户在任何失败场景下只能看到统一文案：

```text
此功能为增值功能，请联系开发者开通或获取支持。
```

渲染层快照中的 `userMessage` 只允许该字面量或 `null`，不包含故障码、诊断详情、模块路径、端口或底层错误文本。以下信息只属于开发者诊断范围：

- 稳定故障码与 `fault.detail` 结构化详情；
- 模块目录、用户数据目录、日志文件路径等宿主机路径；
- 引擎进程 PID、端口、退出码、HTTP 状态码与原始响应；
- 引擎标准输出、标准错误、堆栈、命令行参数与环境变量；
- 任何形式的访问令牌、私钥、签名原文与底层系统错误文本。

界面侧只负责展示统一提示与控件状态；排障时由开发者从本机日志、模块目录与模块自带日志中取信息。

## 2. 诊断日志与数据位置

`userData` 指 `app.getPath('userData')`。Windows 正式包通常为 `%APPDATA%\Yuna`，隔离调试实例可能使用调试脚本注入的独立目录，以实际值为准。

| 内容 | 路径 | 说明 |
| --- | --- | --- |
| Yuna 主进程诊断日志 | `<userData>/logs/local-llm/local-llm-diagnostics.jsonl` | 只追加的 JSONL；记录主进程归一化后的稳定故障 |
| 服务配置 | `<userData>/local-llm/config.json` | 最后成功模块入口、模块标识/版本与 Windows 后端；不含令牌 |
| 引擎数据目录 | `<userData>/local-llm/data` | 通过环境变量 `YUNA_LOCAL_LLM_DATA_DIR` 传给引擎 |
| 启动锁 | `<userData>/local-llm/local-llm-startup.lock.json` | 进程、端口、模块与启动时间；用于崩溃恢复与去重 |
| 下载安装的模块根目录 | `<userData>/local-llm/modules` | 仅当主进程提供分发清单时使用该默认目录 |
| 引擎日志 | 模块根目录下由清单 `dataLayout.logsDir` 声明的目录（通常为 `logs/`） | 由引擎模块自行落盘；Yuna 不集中收集引擎日志 |

引擎进程由 Yuna 以模块根目录为工作目录启动，入口来自清单 `entrypoint`，默认不附加命令行参数。Yuna 读取标准输出第一行握手 JSON，标准错误只被排空、不落盘；因此引擎必须自己把 llama.cpp 与模型加载日志写到 `dataLayout.logsDir`，不要依赖宿主保存标准错误。

开发态设置 `YUNA_DEBUG_USER_DATA` 等隔离参数时，请到该次调试实例实际使用的 `userData` 下查找日志，不要误读主目录下的历史日志。

### 2.1 诊断日志格式

每行是一条独立 JSON：

```json
{
  "version": 1,
  "timestamp": "2026-12-19T11:22:33.000Z",
  "fault": {
    "code": "module_manifest_key_untrusted",
    "detail": { "key_id": "yuna-local-llm-dev-20261219" }
  }
}
```

- `fault.code` 只会是共享契约冻结的稳定故障码。
- `detail` 可为 `null` 或对象；键必须满足小写下划线命名并经过敏感词过滤，字符串值也有长度与形态限制，可能被裁剪或丢弃。
- 诊断日志不记录堆栈、令牌、原始错误文本与网络响应体；文件以 `0600` 权限追加写入。
- 写入失败不会影响主流程，因此“日志里没有”不代表没有发生故障，可能只是故障未走到服务层记录点（例如引擎侧自身失败）。

在 PowerShell 中查看最近记录（把 `$userData` 换成实际目录）：

```powershell
$userData = Join-Path $env:APPDATA 'Yuna'
Get-Content -Tail 30 -Path (Join-Path $userData 'logs\local-llm\local-llm-diagnostics.jsonl')
```

## 3. 故障码分类与排查方向

完整故障码以 `src/shared/localLlm/contracts.ts` 的 `LOCAL_LLM_FAULT_CODE_LIST` 为准。下表按处理阶段分组。

### 3.1 模块选择、清单与签名

| 故障码 | 常见原因 | 排查动作 |
| --- | --- | --- |
| `module_not_configured` | 尚未选择模块，或配置损坏后被当作未配置 | 在界面重新选择模块目录或清单文件 |
| `module_selection_invalid` | 选择既不是目录也不是清单/入口文件，或所选文件不是清单声明的入口 | 确认用户选的是模块根目录、清单 JSON 或入口文件 |
| `module_not_found` | 模块目录或清单文件不存在 | 确认目录仍然存在且包含 `local-llm-module.json` |
| `module_unreadable` | 清单或文件无读取权限 | 检查文件 ACL 与占用情况 |
| `module_manifest_invalid` | 清单 JSON 非法、缺字段或类型错误 | 对照 `src/shared/localLlm/contracts.ts` 的清单字段逐项核对 |
| `module_manifest_unknown_field` | 清单含有契约之外的字段 | 删除未知字段；清单为严格结构，任何多余字段都会被拒绝 |
| `module_manifest_path_unsafe` | 路径是绝对路径、含 `..`、反斜杠、盘符、空段、末尾斜杠或 NUL | 路径统一使用正斜杠相对路径，例如 `bin/yuna-local-llm.exe` |
| `module_manifest_hash_invalid` | `sha256` 不是 64 位小写十六进制 | 用签名脚本重新生成，不要手写摘要 |
| `module_manifest_entrypoint_missing` | `entrypoint` 不在 `files` 中 | 确保入口文件参与扫描且未被 `--exclude` 或数据目录规则排除 |
| `module_manifest_duplicate_file` | `files` 中出现重复路径 | 重新签名生成去重后的清单 |
| `module_manifest_signature_missing` | 缺少 `local-llm-module.sig.json` | 用签名脚本重新生成签名文件 |
| `module_manifest_signature_invalid` | 签名 JSON 非法、算法不是 `ed25519`、base64 非法、签名不是 64 字节，或清单被改动后验签失败 | 确认签名覆盖的是清单**原始字节**；重新签名，不要重新格式化清单 |
| `module_manifest_key_untrusted` | 签名的 `keyId` 不在受信公钥表内，或受信表未加载到公钥、公钥非法 | 检查下方 3.2 的受信公钥资源与开发密钥 |
| `module_file_missing` | 清单声明的文件不存在 | 核对模块目录是否完整，是否漏拷文件 |
| `module_file_hash_mismatch` | 文件内容与清单记录的 sha256 不一致 | 文件被改动、被替换或打包时换行被改写；重新扫描签名 |
| `module_file_symlink_rejected` | 模块内存在符号链接/目录联接，或入口经符号链接解析 | 用真实文件替换链接；模块包内不允许链接 |
| `platform_unsupported` | 清单 `platform` 与宿主不一致 | 使用对应平台构建的模块包 |
| `arch_unsupported` | 清单 `arch` 与宿主不一致 | 使用对应架构（x64/arm64）构建的模块包 |
| `protocol_incompatible` | `hostProtocol.min/max` 不包含宿主协议版本 1，或范围本身非法 | 对齐清单 `hostProtocol` 与宿主协议版本 |

#### 受信公钥资源

`module_manifest_key_untrusted` 首先检查受信公钥资源本身：

- 开发态：`app.getAppPath()/resources/local-llm/trusted-keys.json`，仓库内即 `resources/local-llm/trusted-keys.json`。
- 打包态：`process.resourcesPath/resources/local-llm/trusted-keys.json`。
- 格式：`{ "version": 1, "description": "可选说明", "keys": [{ "keyId": "...", "publicKey": "<SPKI PEM 或 SPKI DER base64>" }] }`。
- 文件缺失、读取失败、JSON 非法、版本不符、出现未知字段、`keyId` 非法/重复、公钥不是 Ed25519 时，整份资源按空表处理，服务仍可启动，但随后所有模块选择都会得到 `module_manifest_key_untrusted`，诊断里会带 `key_id`。
- 受信公钥只在服务首次创建时同步加载一次，修改资源后需要重启应用；资源文件严格校验，不要在其中保留注释或其他自定义字段。
- 当前随包资源里是 **Windows x64 正式发布公钥** `yuna-local-llm-release-win-20261220`；对应私钥保存在仓库之外的受控发布密钥位置。原开发验收密钥 `yuna-local-llm-dev-20261219` 已从受信资源移除，详见 [模块分发与信任](./module-distribution.md)。

进一步定位顺序：核对签名文件的 `keyId` 与资源中的条目完全一致；核对 `publicKey` 是否能被 `node:crypto` 解析为 Ed25519 公钥；核对签名时的清单原始字节与当前磁盘字节完全一致（不要手动改缩进或换行）。

### 3.2 配置与下载

| 故障码 | 常见原因 | 排查动作 |
| --- | --- | --- |
| `config_invalid` | 配置文件结构非法 | 配置损坏会按未配置处理；重新选择模块，必要时删除 `config.json` 后重试 |
| `config_write_failed` | 配置目录不可写、磁盘满或原子替换失败 | 检查目录权限与磁盘空间 |
| `download_failed` | 下载中心任务失败、镜像不可用或文件哈希不一致 | 查看下载中心任务状态与日志；确认受信分发清单里的地址与哈希 |
| `download_cancelled` | 用户取消或调用方取消信号触发 | 属于预期取消，确认旧版本仍然可用 |

模块下载复用既有下载中心，Yuna 不新增下载实现；安装完成前不会切换当前有效模块。

### 3.3 进程、握手、健康检查与引擎

| 故障码 | 常见原因 | 排查动作 |
| --- | --- | --- |
| `process_spawn_failed` | 入口不存在、无执行权限、缺少依赖 DLL、命令无法启动 | 确认入口路径与工作目录；在命令行手动启动引擎（见第 4 节） |
| `process_start_failed` | 数据目录创建失败、启动前校验或启动流程失败 | 检查 `<userData>/local-llm/data` 权限与磁盘空间 |
| `process_handshake_failed` | 标准输出第一行不是合法握手 JSON，或包含多余输出 | 标准输出只允许一行握手 JSON；日志写到模块日志目录，不要混入 stdout |
| `process_handshake_timeout` | 启动后未在默认 30 秒内输出握手 | 检查引擎是否卡在加载、CUDA 初始化或被杀毒软件拦截 |
| `process_health_failed` | 握手后健康检查返回失败或非 2xx | 手动请求 `GET /v1/health` 核对响应信封与字段 |
| `process_health_timeout` | 健康检查在重试与超时内未就绪 | 检查端口是否仅监听 `127.0.0.1`、引擎是否仍在运行 |
| `engine_exited` | 运行中引擎退出、标准输出关闭 | 查看模块日志、退出码、显卡驱动与显存情况 |
| `engine_unavailable` | 引擎当前不可用（未运行、启动失败或状态不允许） | 查看同一时间线的前置故障码与模块日志 |
| `engine_auth_failed` | 引擎拒绝了本次启动令牌 | 确认引擎从环境变量 `YUNA_LOCAL_LLM_TOKEN` 读取令牌，且没有把令牌写到别处 |
| `engine_request_failed` | 引擎返回非 2xx 或失败信封 | 查看模块日志；不要依赖原始响应文本出现在诊断日志里 |
| `engine_timeout` | 请求超过超时 | 检查模型加载、GPU 与引擎日志；冷启动等待由就绪机制处理，不等同于普通请求超时 |
| `engine_protocol_error` | 响应不符合 v1 契约信封或字段校验失败 | 对照契约与引擎版本；检查是否混用了不同协议版本 |
| `engine_request_invalid` | 宿主发出的请求未通过校验（接口参数错误） | 记录复现步骤，检查调用参数与契约版本 |
| `process_termination_failed` | 退出时无法终止整棵进程树 | 检查 PID 是否仍存活；必要时手动清理并确认无孤儿进程 |
| `startup_lock_failed` | 启动锁读写失败，或接管旧实例失败 | 检查 `<userData>/local-llm/local-llm-startup.lock.json` 与旧进程是否存活 |

默认时间参数：握手超时 30 秒，单次健康探测 2 秒、最多 10 次、间隔 250 毫秒，能力查询 5 秒，普通管理请求 10 秒。不要通过改大超时掩盖引擎无响应的问题。

### 3.4 模型与实例

| 故障码 | 常见原因 | 排查动作 |
| --- | --- | --- |
| `model_scan_failed` | 模型目录不存在、不可读或扫描异常 | 确认 `modelsDir` 位置、模型文件权限与扫描日志 |
| `model_not_found` | 请求的模型标识不在扫描结果中 | 重新扫描模型目录 |
| `model_unsupported` | 量化、架构或能力不被当前引擎/后端支持 | 查看引擎能力响应与模型元数据；必要时更换模型或后端 |
| `model_insufficient_memory` | 预估显存或内存不足 | 降低上下文、GPU 层数或更换更小的量化；核对实际可用显存 |
| `model_load_failed` | 权重损坏、加载器失败或后端初始化失败 | 查看模块日志与 llama.cpp 日志；校验 GGUF 与 GPU 驱动 |
| `model_load_timeout` | 加载超过阈值 | 检查磁盘速度、显存与驱动；首次冷加载可能较慢 |
| `model_unload_failed` | 卸载过程中引擎报错 | 查看模块日志；必要时终止实例进程树 |
| `model_unload_blocked` | 存在活跃请求或等待请求，不能卸载 | 等请求结束或先停止流式请求 |
| `instance_not_found` | 实例 ID 不存在或已释放 | 重新拉取实例列表/快照 |

### 3.5 能力、对话与兜底

| 故障码 | 常见原因 | 排查动作 |
| --- | --- | --- |
| `capability_unsupported` | 请求的能力（视觉、工具调用等）引擎未声明支持 | 查看 `/v1/capabilities` 与模型能力 |
| `chat_request_invalid` | 对话请求不符合契约 | 检查请求字段与模型标识；不要把内部错误信息透出到用户界面 |
| `chat_failed` | 推理过程中失败或取消 | 查看模块日志、流式错误事件与 GPU 状态 |
| `chat_cancelled` | 用户停止生成或连接断开 | 属于预期行为；确认租约与流已释放 |
| `internal_error` | 宿主内部断言或无法归类的内部失败 | 记录复现步骤与诊断日志，按代码路径排查 |
| `unknown_error` | 兜底故障码 | 需结合时间线、模块日志与复现步骤定位 |

## 4. 手动验证引擎命令与参数

在怀疑宿主启动参数、工作目录或环境变量问题时，可以在独立临时目录中手动启动引擎，避免影响用户配置和正在运行的模块。以下命令只用于开发者本机验证。

```powershell
$moduleRoot = 'D:\work\local-llm-module'
$dataDir = Join-Path $env:TEMP 'local-llm-manual-data'
$stdoutFile = Join-Path $env:TEMP 'local-llm-manual-stdout.txt'
$stderrFile = Join-Path $env:TEMP 'local-llm-manual-stderr.txt'
New-Item -ItemType Directory -Force -Path $dataDir | Out-Null

# 每次手动验证使用新的临时令牌，只放在环境变量中
$env:YUNA_LOCAL_LLM_TOKEN = [guid]::NewGuid().ToString('N')
$env:YUNA_LOCAL_LLM_DATA_DIR = $dataDir

Push-Location $moduleRoot
$engine = Start-Process -FilePath '.\bin\yuna-local-llm.exe' -PassThru -NoNewWindow `
  -RedirectStandardOutput $stdoutFile -RedirectStandardError $stderrFile
Pop-Location
```

然后等待、读取第一行握手并请求健康接口。注意端口是每次随机的，下面只是读取办法：

```powershell
$handshake = (Get-Content -TotalCount 1 -Path $stdoutFile) | ConvertFrom-Json
$headers = @{ Authorization = "Bearer $env:YUNA_LOCAL_LLM_TOKEN" }
Invoke-RestMethod -Uri ("http://127.0.0.1:{0}/v1/health" -f $handshake.port) -Headers $headers
Invoke-RestMethod -Uri ("http://127.0.0.1:{0}/v1/capabilities" -f $handshake.port) -Headers $headers
```

验证要点：

1. 标准输出的第一行必须且只能是握手 JSON，包含 `protocolVersion`（固定为 1）、`port`、`moduleVersion`，且不能有 BOM 或其他输出。
2. 引擎只监听回环地址 `127.0.0.1`，端口由系统分配；不接受浏览器来源，也不需要 CORS。
3. 健康、能力、模型与对话接口都要求 `Authorization: Bearer <令牌>`，令牌从环境变量 `YUNA_LOCAL_LLM_TOKEN` 读取。
4. `YUNA_LOCAL_LLM_DATA_DIR` 是引擎唯一的数据目录来源；手动验证时使用临时目录，不要指向真实用户目录。
5. 手动验证结束后结束进程，并清理临时目录与本次环境变量：

```powershell
Stop-Process -Id $engine.Id -Force -ErrorAction SilentlyContinue
Remove-Item -Recurse -Force $dataDir, $stdoutFile, $stderrFile -ErrorAction SilentlyContinue
Remove-Item Env:YUNA_LOCAL_LLM_TOKEN, Env:YUNA_LOCAL_LLM_DATA_DIR -ErrorAction SilentlyContinue
```

不要用 `cmd /c` 拼接清单字段、模型路径或令牌，也不要把令牌放进命令行参数或截图。手动启动不能替代应用内的真实模型验收，只用于判断失败发生在宿主还是引擎侧。

### 4.1 常见“命令/参数失败”的区分方法

| 现象 | 优先核对 |
| --- | --- |
| 双击入口能启动，Yuna 启动报 `process_spawn_failed` | 入口相对路径、文件权限、工作目录、依赖 DLL 是否齐全；不要假设 PATH 与桌面一致 |
| 手动能启动，Yuna 报 `process_handshake_timeout` | 是否向 stdout 打印了其他内容；是否把日志写到 stdout；首次加载是否超过 30 秒 |
| 握手成功但 `process_health_failed` | `/v1/health` 是否返回 `{ ok: true, value: ... }` 信封、字段是否严格匹配契约 |
| 对话报 `engine_auth_failed` | 引擎是否读取 `YUNA_LOCAL_LLM_TOKEN`；是否错误地缓存了上一次启动的令牌 |
| 切换模块后旧端口继续响应 | 旧进程是否被进程树终止；启动锁是否残留；必要时手动确认 PID |
| 模型加载失败但诊断只有 `model_load_failed` | 模块日志里的 llama.cpp 输出、GGUF 路径与显存；诊断不记录底层原文 |

## 5. 令牌与隐私约束

- 每次启动引擎由宿主生成随机令牌，经环境变量 `YUNA_LOCAL_LLM_TOKEN` 注入，不得写入命令行、配置、日志、渲染层响应或错误文案。
- 引擎只监听 `127.0.0.1` 的随机端口；`YUNA_LOCAL_LLM_DATA_DIR` 指向宿主控制的数据目录。
- 诊断详情只保留白名单清洗后的键值；不要为了排障把令牌、Authorization 头、Cookie、完整请求体或用户对话内容写进日志。
- 引擎日志由模块自己控制，同样禁止记录令牌与完整提示词；需要复现问题时优先保留模型元数据、阶段、退出码与稳定故障码。
- 开发私钥只保存在仓库之外的本机路径，不得入仓、不得贴进诊断日志、不得公开传输；对外分享诊断信息前先检查是否包含用户目录、模型路径、设备名与用户名。
- 引擎返回的模型元数据视为不可信输入，只用于展示与加载决策，不能执行其中的文本。

## 6. 已知诊断限制

- 诊断日志当前只记录到达 `LocalLlmService` 的故障；引擎内部日志与 llama.cpp 日志需要到模块声明的日志目录查看。
- 宿主的 `LocalLlmSupervisor` 默认不持久化引擎标准输出/标准错误原文，也不提供开发诊断界面；排障依赖本机文件与模块日志。
- 诊断详情是清洗后的辅助信息，可能缺少路径或原因字段，不能把它当作完整事件记录。
- 真实 llama.cpp、GGUF、GPU、打包产物与主题验收尚未完成时，自动测试通过不代表实机可用；验收状态见 [验收记录](./acceptance.md)。
