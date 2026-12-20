# 本地 LLM 模块分发与信任

> 面向模块发布者、开发与验收人员。说明模块目录、清单、Ed25519 分离签名、受信公钥资源、签名工具，以及当前下载中心与受信分发清单的接入状态。

## 1. 范围与边界

本地 LLM 增值能力由随应用发布的前端/主进程代码与**外部引擎模块**组成：

- Yuna 应用内包含管理窗口、主进程服务、模块校验、进程托管与网关适配；
- 外部引擎模块（Rust 管理进程及其依赖的 llama.cpp runtime）由开发者独立构建、签名与分发，不随 Yuna 安装包发布；
- GGUF 模型权重、视觉投影器、草稿模型与 LoRA 由开发者交付或放在模块声明的模型目录，同样不进入 Yuna 的 `resources`、`extraResources`、`asarUnpack` 或安装产物；
- 模块下载只复用既有下载中心，宿主不新增下载客户端；渲染层不能传入任意下载地址。

宿主只接受同时满足以下条件的模块：清单结构合法、签名可信、`platform`/`arch` 与宿主一致、`hostProtocol` 兼容、文件清单齐全且哈希匹配、路径不越界且没有符号链接。

## 2. 模块目录结构

```text
local-llm-module/
├── local-llm-module.json          # 模块清单（被签名）
├── local-llm-module.sig.json      # 分离签名（不参与哈希清单）
├── bin/
│   └── yuna-local-llm.exe         # entrypoint 示例
├── share/
│   └── runtime.dll                # 模块依赖的运行库示例
├── models/                        # 运行期模型目录，默认不进入签名清单
└── logs/                          # 运行期模块日志目录，默认不进入签名清单
```

- 清单与签名文件名固定为上表两个名字，放在模块根目录。
- 模块根目录内不允许符号链接或目录联接；入口与清单声明的每个文件都必须位于模块根目录之内。
- `models/`、`logs/` 是运行期数据目录示例；清单通过 `dataLayout` 声明实际相对路径。签名工具默认跳过 `dataLayout.modelsDir` 与 `dataLayout.logsDir`，避免把本机模型和日志签进包。

## 3. 清单字段

清单严格使用契约 `LocalLlmModuleManifest`，拒绝未知字段与重复路径：

```json
{
  "kind": "yuna-local-llm-module",
  "schemaVersion": 1,
  "moduleId": "developer.local-llm",
  "moduleVersion": "1.0.0",
  "hostProtocol": { "min": 1, "max": 1 },
  "platform": "win32",
  "arch": "x64",
  "entrypoint": "bin/yuna-local-llm.exe",
  "files": [
    {
      "path": "bin/yuna-local-llm.exe",
      "sha256": "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef"
    },
    {
      "path": "share/runtime.dll",
      "sha256": "fedcba9876543210fedcba9876543210fedcba9876543210fedcba9876543210"
    }
  ],
  "dataLayout": { "modelsDir": "models", "logsDir": "logs" }
}
```

| 字段 | 约束 |
| --- | --- |
| `kind` | 固定为 `yuna-local-llm-module` |
| `schemaVersion` | 固定为 `1` |
| `moduleId` | `^[a-z0-9][a-z0-9._-]{0,127}$` |
| `moduleVersion` | 语义化版本，如 `1.0.0`、`1.2.0-rc.1` |
| `hostProtocol.min` / `max` | 不小于 1 的整数，`min <= max`，必须包含宿主协议版本（当前为 `1`） |
| `platform` | `win32`、`darwin`、`linux` 之一，必须与宿主一致 |
| `arch` | `x64`、`arm64` 之一，必须与宿主一致 |
| `entrypoint` | 模块内安全相对路径，必须出现在 `files` 中 |
| `files` | 至少一项；路径安全且不重复；`sha256` 为 64 位小写十六进制 |
| `dataLayout.modelsDir` / `logsDir` | 模块内安全相对路径；不能与 `entrypoint` 等清单路径冲突 |

相对路径规则（同时适用于 `files[].path`、`entrypoint`、`dataLayout` 与脚本的 `--exclude` 目标）：使用正斜杠，不以 `/` 或盘符开头，不包含反斜杠、NUL、`.` 或 `..` 路径段、连续斜杠或末尾斜杠。

## 4. 文件清单与哈希

- 每个 `files[].path` 对应模块目录内的一个普通文件，`sha256` 是文件**原始字节**的 SHA-256 十六进制摘要。
- Yuna 在启动模块前逐个校验清单声明的文件是否存在、是否经过符号链接、哈希是否一致；任何不一致即拒绝启动并保留上一个有效模块。
- 只有清单中列出的文件会被校验。未列入清单的额外文件不会被哈希校验，也不受签名保护，不应当承载运行所需内容。签名工具会扫描目录内全部未排除文件，因此生成的清单自然覆盖所有随包文件。
- 清单文件与签名文件自身永远不进入 `files`。
- 模块内的运行期数据目录（`modelsDir`、`logsDir`）默认不签名；`--include-data-dirs` 可改变该行为，但不要把本机模型或日志签进分发包。

## 5. Ed25519 分离签名

签名文件固定为 `local-llm-module.sig.json`，结构严格：

```json
{
  "algorithm": "ed25519",
  "keyId": "yuna-local-llm-release-win-20261220",
  "signature": "<对清单原始字节的 Ed25519 签名，标准 base64>"
}
```

- `keyId` 长度 1–128；`signature` 为 64 字节 Ed25519 签名的标准 base64（可逆、无空白）。
- **签名覆盖清单文件写出的原始字节**，不做 JSON 规范化、字段重排或换行转换。`local-llm-module.json` 任意一个字节变化（包括缩进、末尾换行、CRLF、字段顺序）都会导致验签失败。
- 签名文件本身不参与 `files`，也不被签名覆盖。
- 验签流程：读取可信公钥表中 `keyId` 对应的公钥 → 校验签名结构与长度 → 用 Ed25519 对清单原始字节验签。`keyId` 不存在或公钥非法返回 `module_manifest_key_untrusted`；签名格式错误或不匹配返回 `module_manifest_signature_invalid`。
- 签名工具固定写出 2 空格缩进、末尾带换行的清单文本，再对这份字节签名；请直接使用工具，不要手工编辑生成的清单。

## 6. 受信公钥资源

受信公钥随应用分发，由主进程启动服务时同步读取；资源格式如下：

```json
{
  "version": 1,
  "description": "可选说明文本；开发验收公钥需注明生产发布前替换",
  "keys": [
    {
      "keyId": "yuna-local-llm-release-win-20261220",
      "publicKey": "-----BEGIN PUBLIC KEY-----\n<Ed25519 SPKI PEM 内容>\n-----END PUBLIC KEY-----\n"
    }
  ]
}
```

- `publicKey` 接受两种形态：以 `-----BEGIN PUBLIC KEY-----` 开头的 SPKI PEM 文本，或 SPKI DER 的 base64 文本；私钥 PEM 会被拒绝，不会被派生为公钥。
- 严格校验：顶层只允许 `version`、`description`、`keys`；`version` 必须为 `1`；`description` 若存在必须是不超过 500 字符的字符串；`keys` 必须是非空数组且不超过 64 项；条目只允许 `keyId` 与 `publicKey`；`keyId` 必须匹配 `^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$` 且不能重复或为保留属性名；公钥必须能解析为 Ed25519 公钥。
- **整份资源是原子校验的**：任何一项非法都会让整份资源返回空表，而不是跳过坏条目。文件缺失、不可读或 JSON 非法同样返回空表，且不会影响宿主启动。
- 公钥只在服务首次创建时加载一次；改动资源后需重启应用。资源为空表时，任何真实模块的签名都会得到 `module_manifest_key_untrusted`。

加载路径（`LocalLlmTrustedKeys.ts` 中的 `resolveLocalLlmTrustedKeysPath`）：

| 运行形态 | 路径 |
| --- | --- |
| 开发态 | `app.getAppPath()/resources/local-llm/trusted-keys.json`（仓库内为 `resources/local-llm/trusted-keys.json`） |
| 打包态 | `process.resourcesPath/resources/local-llm/trusted-keys.json` |

仓库当前随包资源 `resources/local-llm/trusted-keys.json` 包含 **Windows x64 正式发布**公钥：

- `keyId`：`yuna-local-llm-release-win-20261220`
- 类型：Ed25519
- 对应私钥保存在仓库之外的受控发布密钥位置（PKCS#8 PEM，不记录在仓库、不写入日志、不复制到 `resources`；文档与仓库中只保留公钥）
- 原开发/验收公钥 `yuna-local-llm-dev-20261219` 已从受信资源移除，不再受信；本地 Windows 测试模块已用 Windows 发布密钥重新签名
- 当前受信资源只覆盖 Windows x64；其他平台仍待对应平台包与发布流程加入

**后续轮换**：由发布流程生成新的 Ed25519 密钥对，只把新公钥（建议使用新的 `keyId`，如 `yuna-local-llm-release-win-<批次>`）写入受信公钥资源；正式私钥保存在发布系统或受控密钥存储中。可以使用“新增新 `keyId` → 重新签名模块 → 移除旧 `keyId`”完成轮换；移除条目即撤销对应公钥，签名该公钥的模块随即失效。

## 7. 签名与打包工具

脚本位置：`scripts/local-llm/sign-module.mjs`，纯 Node ESM，仅依赖 `node:crypto` 与 `node:fs`。

PowerShell 示例（开发验收密钥）：

```powershell
node scripts/local-llm/sign-module.mjs `
  --module-dir "D:\work\local-llm-module" `
  --module-id developer.local-llm `
  --module-version 1.0.0 `
  --platform win32 `
  --arch x64 `
  --entrypoint bin/yuna-local-llm.exe `
  --models-dir models `
  --logs-dir logs `
  --key-id yuna-local-llm-release-win-20261220 `
  --private-key "<仓库外的受控 Windows 发布私钥路径>\signing-key.pem"
```

参数：

| 参数 | 必填 | 默认 | 说明 |
| --- | --- | --- | --- |
| `--module-dir` | 是 | — | 模块根目录（必须是真实目录，不允许符号链接） |
| `--module-id` | 是 | — | 模块标识 |
| `--module-version` | 是 | — | 语义化版本 |
| `--platform` | 是 | — | `win32` / `darwin` / `linux` |
| `--arch` | 是 | — | `x64` / `arm64` |
| `--entrypoint` | 是 | — | 入口相对路径，必须在待签名文件列表内 |
| `--key-id` | 是 | — | 签名 `keyId`，须与受信公钥资源匹配 |
| `--private-key` | 是 | — | Ed25519 PKCS#8 PEM 私钥路径；脚本只读取，不输出内容 |
| `--models-dir` | 否 | `models` | 写入 `dataLayout.modelsDir` |
| `--logs-dir` | 否 | `logs` | 写入 `dataLayout.logsDir` |
| `--host-protocol-min` / `--host-protocol-max` | 否 | `1` / `1` | 清单 `hostProtocol` 范围 |
| `--exclude` | 否 | — | 额外排除的文件或目录相对路径，可重复 |
| `--include-data-dirs` | 否 | 关闭 | 不排除 `modelsDir` 与 `logsDir` |
| `--help` / `-h` | 否 | — | 输出用法 |

行为：

1. 递归扫描模块目录，拒绝符号链接与非普通文件，按路径字典序生成 `files`，逐个计算 sha256。
2. 清单文件、签名文件及默认数据目录始终被排除；`--exclude` 命中的文件或前缀目录同样跳过。
3. 校验模块标识、版本、平台、架构、路径与 `entrypoint` 归属，非法输入以非零退出码结束且不输出私钥。
4. 以 2 空格缩进 + 末尾换行构建清单，对这份原始字节签名，先原子写入清单，再写入签名文件；重复运行结果稳定。
5. 私钥读取失败、算法不是 Ed25519 或签名失败时只输出概括错误，不包含私钥内容。
6. 工具不负责启动应用、不负责模型下载，也不会修改受信公钥资源。

签名完成后，可用 `resolveLocalLlmModule`（单测）或重启应用选择模块目录完成端到端验证。若清单被再次格式化、文件被修改或 `keyId` 不在受信资源中，解析器会返回对应的稳定故障码。

## 8. llama.cpp runtime、模型与外部引擎不入包

- llama.cpp 可执行文件、CUDA/ROCm/Vulkan 运行库、GGUF 模型、视觉投影器与草稿模型不得出现在 Yuna 的 `resources`、`extraResources`、`asarUnpack`、安装包或前端静态资源中。
- 这些内容由外部引擎模块自带或由开发者交付到模块声明的模型目录；Yuna 只校验模块清单与哈希，并通过环境变量传入数据目录与临时令牌。
- 构建/打包流水线不得把开发验收模块、临时假模块、`release/module.manifest.json` 或模型文件复制进 Yuna 安装包。`release/module.manifest.json` 属于外部模块仓库的分发产物，不在本仓库生成。
- 打包后的 Yuna 在未配置模块时仍应正常显示模块选择入口与统一不可用提示，不得因为缺少引擎或模型出现空白、崩溃或额外错误文案。

## 9. 下载中心复用与受信分发清单的现状

宿主侧已有类型与适配（W2/W3）：

- `src/main/utils/localLlm/LocalLlmModuleDistribution.ts` 定义受信分发清单格式：`schemaVersion: 1`，`entries[]` 含 `moduleId`、`moduleVersion`、`platform`、`arch`、`files[]`；每个文件含安全相对路径 `path`、`sha256` 与镜像 URL 列表 `urls`。
- `src/main/utils/localLlm/LocalLlmModuleInstaller.ts` 通过既有下载中心适配器创建任务、接收进度、暂停/恢复/取消与完成事件，下载完成后交给模块解析器校验；校验成功才激活新模块，旧版本保留。下载来源标识为 `ide.local-model.llm`。
- 分发清单只能来自主进程受信配置：`createLocalLlmService` 的 `distribution` 选项、`installRoot` 或自定义 `installer`。渲染层只能提交 `moduleId`/`moduleVersion` 与取消信号，不能提交 URL。

**当前状态（W8 收尾时）**：

- `LocalLlmServiceRuntime` 现在同时从 `resources/local-llm/module-distribution.json` 读取可选的受信分发清单（开发态 `app.getAppPath()/resources/local-llm/module-distribution.json`，打包态 `process.resourcesPath/resources/local-llm/module-distribution.json`），校验通过后注入服务并自动装配下载中心安装器；文件缺失或非法时为 null，不影响启动，也不会让渲染层传入 URL。
- 当前仓库**没有**发布用 `module-distribution.json`（只提供解析、校验与装配能力，随包资源只有受信公钥）；因此应用默认路径仍没有可点击的下载安装触发界面，发布侧提供受信分发清单后还需补触发入口与实机验收。
- 当前可用的实机路径是“本地已有模块目录/清单/入口文件 → 模块选择 → 签名与哈希校验 → 启动引擎”；下载安装与自动更新应在受信分发清单实际提供并接入触发入口后单独验收（见 [验收记录](./acceptance.md) 的待执行项）。
- 不要把下载地址写进前端、文档或资源来临时绕过受信配置；分发配置属于主进程受信输入。

## 10. 版本与回滚规则

- 模块使用独立语义化版本，宿主协议范围 `hostProtocol` 决定兼容性；Yuna 不会自动更新模块，也不把模块版本与 Yuna 版本绑定。
- 宿主保留最后成功入口与模块版本，只有新模块通过清单、签名、平台/协议与文件哈希校验且成功激活后，才更新当前有效配置。
- 下载安装失败、校验失败或启动失败不会删除旧版本目录；保留旧版本并继续使用上一个有效模块。
- 回滚通过重新选择上一版模块目录完成。Yuna 不删除任一模块版本及模型文件，版本与模型的清理由开发者负责。
- 更换受信公钥 `keyId` 或撤销旧 `keyId` 会使旧签名模块不可用；回滚到旧模块需要旧密钥仍在受信资源中（或由发布方重新签名）。

## 11. 平台限制

- 契约层面声明支持 `win32`、`darwin`、`linux` 与 `x64`、`arm64`，但清单 `platform`/`arch` 必须与宿主完全一致，不提供交叉平台运行。
- 首版发布范围为 **Windows x64**；macOS、Linux 与 arm64 的模块构建、签名与实机验收待后续平台包加入，未验证前不得宣称可用。
- Windows 下可分别提供 CPU 与 NVIDIA CUDA 等后端变体模块，后端切配与显存行为需在对应真实 GPU 上验收；CUDA 不可用时不得伪装成功或挂起。
- 清单签名是应用内信任机制，不替代操作系统代码签名、SmartScreen 或驱动签名；模块可执行文件与依赖运行库的分发需自行满足平台要求。

## 12. 发布前检查清单

- [ ] 已用正式发布公钥替换 `resources/local-llm/trusted-keys.json` 中的开发公钥，并确认开发 `keyId` 已移除。
- [ ] 正式私钥存放在受控位置，未进入仓库、构建产物、日志或对话记录。
- [ ] 模块清单由 `sign-module.mjs` 生成；签名覆盖清单原始字节，`keyId` 与受信资源一致。
- [ ] 模块目录不含符号链接；`models/`、`logs/` 等运行期数据未被签进清单。
- [ ] 安装包中不存在 llama.cpp、CUDA 运行库、GGUF 模型、开发验收模块或临时清单。
- [ ] 目标平台的 CPU 与 GPU 模块完成真实推理验收；未验证平台与后端在发布说明中明确标注。
- [ ] 真实验收记录、清理结果与未完成项已写入 [验收记录](./acceptance.md)。
