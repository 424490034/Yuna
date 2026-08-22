## ADDED Requirements

### Requirement: 统一 BinaryManager 管理编码 CLI 工具生命周期
系统 SHALL 提供统一 BinaryManager，首期接管编码 CLI 工具（9 个固定 preset + 用户自定义工具）的安装、升级、卸载、已装版本查询与最新版本查询；与现有 bundled 解包器（`initBinaryManager`，rg/mise 解包）共存且互不影响。

#### Scenario: 安装固定 preset 工具
- **WHEN** 调用 `BinaryManager.installTool` 安装 `@anthropic-ai/claude-code`
- **THEN** 通过 mise 安装 `npm:@anthropic-ai/claude-code` 并 reshim
- **THEN** 安装完成后 `getInstalledVersion` 返回已激活版本

#### Scenario: 工具目录合并固定 preset 与自定义工具
- **WHEN** 查询全部可管理工具
- **THEN** 返回 `CODE_CLI_TOOL_PRESETS` 映射的定义与 `binary.customTools` 中自定义定义的并集

#### Scenario: 与 bundled 解包器并存
- **WHEN** `initBinaryManager` 执行 bundled 解包（rg）
- **THEN** 不触发或影响统一 BinaryManager 的 mise 工具管理

### Requirement: 版本感知（semver 比对）
系统 SHALL 在安装/升级时以 requested 版本为契约，安装完成后按 semver 精确比对验证实际激活版本，而非仅认 active 条目。

#### Scenario: 已 applied 且版本一致时跳过
- **WHEN** 目标工具已激活版本与 requested 版本 semver 一致
- **THEN** 安装流程判定为 no-op，不重复执行 mise 安装

#### Scenario: 已 applied 但 target 版本不同
- **WHEN** 已激活 node 22，requested 目标为 node 20
- **THEN** 执行定向安装 node@20 并激活，不静默保留 node 22

#### Scenario: 安装后验证 requested 版本精确匹配
- **WHEN** 安装完成
- **THEN** `computeApplicationFact` 在 `mise ls --json` 中按 semver（`isSameVersion`）精确匹配 requested，找不到匹配项则安装判定失败（事实为 `broken`）

#### Scenario: 非法 requested 版本被拒绝
- **WHEN** 安装/升级传入的 `targetVersion` 或工具定义中的 `requestedVersion` 不是合法 semver（`latest` 除外）
- **THEN** 安装/升级被拒绝并返回非法版本原因，不执行 mise 命令

### Requirement: 应用事实计算
系统 SHALL 为每个工具计算应用事实 `applied(version) / absent / broken / conflict / unknown`，作为安装、卸载决策的唯一依据。

#### Scenario: 无 requested 且有 active 可运行条目
- **WHEN** 工具已激活版本可运行
- **THEN** 应用事实为 `applied(version)`

#### Scenario: 无任何安装条目
- **WHEN** `mise ls` 中无该工具条目
- **THEN** 应用事实为 `absent`

#### Scenario: 有条目但二进制不可运行
- **WHEN** 工具存在安装条目但二进制不可执行
- **THEN** 应用事实为 `broken`

#### Scenario: requested 未命中
- **WHEN** 工具存在安装条目但 requested 版本与已安装版本 semver 不一致
- **THEN** 应用事实为 `broken`（请求版本未就绪）

#### Scenario: 多个不同版本条目并存
- **WHEN** 同一工具存在多个不同版本安装条目
- **THEN** 应用事实为 `conflict`

#### Scenario: mise 状态不可判读
- **WHEN** `mise ls --json` 解析失败或进程异常
- **THEN** 应用事实为 `unknown`

### Requirement: 自定义工具管理
系统 SHALL 支持用户添加、删除自定义工具定义 `{ name, tool, requestedVersion? }`，持久化于 BinaryPreferenceStore 的 `binary.customTools`，并与固定 preset 统一走同一套安装/升级/卸载/查询链路。

#### Scenario: 添加合法自定义工具
- **WHEN** 用户添加 `{ name: 'MyCli', tool: 'npm:my-cli', requestedVersion: '1.2.0' }`
- **THEN** 定义写入 `binary.customTools`
- **THEN** 后续工具查询包含 `MyCli`

#### Scenario: 校验非法自定义工具
- **WHEN** name 与固定 preset id 冲突、或 tool recipe 不在白名单、或 requestedVersion 非法
- **THEN** 添加被拒绝并返回原因

#### Scenario: 删除自定义工具
- **WHEN** 用户删除一个已安装的自定义工具
- **THEN** 从 `binary.customTools` 移除定义
- **THEN** 若该工具已安装则联动卸载

### Requirement: fail-closed 卸载
系统 SHALL 在卸载时以实时应用事实（而非持久化状态）决策：`unknown`/`conflict` 拒绝卸载并返回原因，`absent` 直接成功，`applied`/`broken` 执行清理并在清理后复验为 absent。

#### Scenario: 状态不可判读时拒绝卸载
- **WHEN** 应用事实为 `unknown`
- **THEN** 卸载被拒绝并返回状态不可判读原因

#### Scenario: 版本冲突时拒绝卸载
- **WHEN** 应用事实为 `conflict`
- **THEN** 卸载被拒绝并返回冲突原因

#### Scenario: 未安装时直接成功
- **WHEN** 应用事实为 `absent`
- **THEN** 卸载直接返回成功，不执行 mise 操作

#### Scenario: 已安装时清理并复验
- **WHEN** 应用事实为 `applied`
- **THEN** 执行 `mise unuse -g` + `mise uninstall --all <tool>` + `mise reshim`
- **THEN** 清理后复验 `getInstalledVersion` 为 absent，复验失败则返回错误

### Requirement: 运行时依赖扫描
系统 SHALL 在卸载前置检查运行时依赖：以 `RUNTIME_DEPS`（npm→node）映射为准，用 `mise ls --installed --json` 扫描当前已装工具中依赖待卸载工具 runtime 的依赖者；存在依赖者时阻断卸载。

#### Scenario: 无依赖者允许卸载
- **WHEN** 扫描 `mise ls --installed --json` 未发现依赖待卸载 runtime 的工具
- **THEN** 返回允许卸载

#### Scenario: 存在依赖者阻断卸载
- **WHEN** 有已装 npm 工具依赖待卸载的 node runtime
- **THEN** 卸载被阻断，返回 `dependency_blocked` 及依赖者清单

#### Scenario: 自包含工具不产生外部依赖
- **WHEN** 待卸载工具为 registry 自包含可执行（非 npm）
- **THEN** 不触发外部 runtime 依赖扫描的阻断

### Requirement: BinaryPreferenceStore 与数据迁移
系统 SHALL 提供 BinaryPreferenceStore（独立 SQLite ListModel），支持 `query` / `edit` / `reset`，存储 `binary.customTools` 与 `binary.toolStates`；首读时从 CodeCliStore 幂等迁移存量 `CodeCliConfigs`。

#### Scenario: query / edit / reset
- **WHEN** 调用 `query()` 返回命名空间内容
- **WHEN** 调用 `edit(patch)` 合并写入
- **WHEN** 调用 `reset()` 恢复默认空状态

#### Scenario: 首读幂等迁移
- **WHEN** `binary.toolStates` 为空且 CodeCliStore 存在存量配置
- **THEN** 一次性迁移 `CodeCliConfigs` 到 `binary.toolStates` 并写回
- **WHEN** 再次读取且 `binary.toolStates` 已存在
- **THEN** 跳过迁移（幂等）

#### Scenario: 存量数据损坏兜底
- **WHEN** CodeCliStore 数据 JSON 解析失败或结构非法
- **THEN** 返回空配置，不阻塞读写自愈

### Requirement: codeCli 后端委托
系统 SHALL 让 codeCli handlers 的 `install` / `remove` / `upgrade` / `checkVersion` / `getLatestVersion` 薄委托统一 BinaryManager；provider 选择、gateway、config 文件渲染、launch、DSH 等 codeCli 专属逻辑保留在 codeCli 模块。

#### Scenario: 安装委托
- **WHEN** 前端调用 `CodeCliInstallTool`
- **THEN** handler 将目标工具与目标版本转发给 `BinaryManager.installTool` 执行

#### Scenario: 版本查询委托
- **WHEN** 前端调用 `CodeCliCheckVersion`
- **THEN** handler 返回 `BinaryManager.getInstalledVersion` 的应用事实结果

#### Scenario: 专属逻辑保留
- **WHEN** 前端调用 provider 启用/配置写入/启动
- **THEN** 仍走 codeCli 模块现有实现，不经由 BinaryManager

### Requirement: 渲染层应用事实与自定义工具 UI
系统 SHALL 在 CodeCli 面板展示应用事实状态（`broken` / `conflict` 态），并提供自定义工具的添加、编辑、删除管理 UI。

#### Scenario: 展示 broken / conflict 状态
- **WHEN** 工具应用事实为 `broken` 或 `conflict`
- **THEN** 版本状态卡展示对应异常状态与提示，卸载按钮展示阻断原因

#### Scenario: 添加自定义工具
- **WHEN** 用户在管理对话框填写合法 name / tool / requestedVersion
- **THEN** 调后端 API 添加并刷新工具列表，新工具出现在面板

#### Scenario: 删除自定义工具
- **WHEN** 用户在管理对话框删除某自定义工具
- **THEN** 调后端 API 删除，若已安装则联动卸载，面板同步刷新
