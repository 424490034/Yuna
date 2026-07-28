## Context

项目代码库中存在多处源自 Cherry Studio 项目的命名引用，包括文件/目录名、常量名、函数名、MCP server 名、工具运行时名、模板目录名、Provider 名、日志上下文等。项目采用 MIT 协议，而 Cherry Studio 采用 AGPL 协议，这些命名残留构成版权合规风险。

此前已清理了注释中的直接 Cherry Studio 引用，但内部命名空间仍保留在代码中。本次变更为纯重构，统一将 `cherry` 前缀替换为 `builtin-`/`builtin`/`autonomy`/`yuan-` 等脱敏命名。

## Goals / Non-Goals

**Goals:**
- 移除所有与 Cherry Studio 相关的命名引用，包括文件/目录名、导出名、常量、函数、类型、测试文案、日志上下文
- 确保所有 import/export 路径同步更新
- 确保所有测试通过

**Non-Goals:**
- 不修改业务逻辑
- 不修改功能行为
- 不涉及数据库 schema 变更
- 不涉及 API 接口格式变更（仅重命名工具名，协议格式不变）

## Decisions

### 1. 命名映射规则

| 原命名 | 新命名 | 说明 |
|--------|--------|------|
| `cherryBuiltin*` | `builtin*` | 文件/目录/常量/函数 |
| `cherry-tools` | `builtin-tools` | MCP server 名称 |
| `cherry-autonomy-tools` | `autonomy-tools` | MCP server 名称 |
| `cherryAutonomy*` | `autonomy*` | 文件/目录/常量/函数/类型 |
| `mcp__cherry-tools__*` | `mcp__builtin-tools__*` | 工具运行时名 |
| `cherry-assistant` | `builtin-assistant` | 模板目录名 |
| `CherryIn*` | `YuanIn*` | Provider 扩展 |
| `cherryin` | `yuanin` | Provider 标识 |
| `cherry-` (config prefix) | `cli-` | Claude Code CLI 配置前缀 |

### 2. 重命名策略

采用 **原地重命名** 策略，不创建新文件再删除旧文件。对于目录重命名，使用 git mv；对于文件内导出名，使用 SearchReplace 批量修改。

### 3. 修改顺序

为避免 import 断裂，按以下顺序执行：
1. 先重命名目录（git mv）— 确保目录存在
2. 再修改文件内导出名（常量、函数、类型、接口）
3. 更新所有 import 该模块的引用文件
4. 更新测试文件中的 describe/it 文案和 import
5. 更新日志上下文字符串
6. 更新 toolRegistry 和 settingsBuilder 中的工具名

## Risks / Trade-offs

- **[风险]  import 路径变更导致编译失败** → 按依赖顺序修改，先改被依赖的模块，再改引用方
- **[风险]  遗漏引用** → 修改完成后通过 grep 验证 `cherry` 关键词（排除 git cherry-pick）
- **[风险]  测试用例中的硬编码字符串** → 测试中所有 `mcp__cherry-tools__*` 等字符串需同步更新
- **[风险]  cherry-tools 作为 MCP server 标识被外部依赖** → 仅为内部使用，不对外暴露，无兼容性问题