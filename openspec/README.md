# openspec/

OpenSpec 规范变更工作区。当前活跃变更：

| 变更 | 描述 | 状态 |
|------|------|------|
| 2026-10-21-ide-kernel-runtime-phase1 | 运行时栈补齐一期（内核可交付）：上下文与会话维护、provider 原生压缩、任务执行与编排、流式 steering、暂停门 + 二期外环扩散 | 📋 设计完成（phase=design） |
| F41-edge-ai-engine-autopilot | Edge AI 引擎替换为 AutoPilot（混合迁移方案） | 📋 待评审门控 |
| F39-edge-webview-debug | Edge WebView 调试与外部浏览器控制（纯 MCP 架构） | 📋 待评审门控 |

## 目录结构

```
openspec/
├── README.md                     # 本文件（索引）
├── changes/                      # 活跃变更工作区
│   └── {变更名}/
│       ├── .pulse.yaml          # 变更工作流状态（Pulse 原生 + 项目扩展字段）
│       ├── proposal.md           # 产品需求提案
│       ├── design.md             # 架构设计文档
│       ├── tasks.md              # 完成进度（任务拆解 + 里程碑）
│       ├── tech-debt.md          # 技术债（可选）
│       └── specs/                # 详细规格
│           ├── interface.md      # 接口设计文档
│           ├── testing.md        # 测试用例文档
│           └── ui-design.md      # 页面与动效设计文档
├── workspaces/                   # 变更工作目录（gitignore，归档时自动清理）
│   └── {变更名}/                 # 变更开发期间的工作副本（如 git worktree 副本）
├── archive/                      # 已归档变更快照（只读）
│   └── {变更名}/v{N}/            # 版本快照
└── _knowledge/                   # 知识库（由 docs:knowledge 生成）
    ├── index.md                  # 全局索引
    └── {变更名}.md               # 单条知识条目
```

## 工作流命令

| 命令 | 用途 | Pulse CLI 等价 |
|------|------|----------------|
| `pnpm run docs:status` | 查询活跃变更（含治理模式标注） | `pulse status`（简化版，无 governance/design 检查） |
| `pnpm run docs:lint` | 校验文档完整性（阻断 error） | — |
| `pnpm run docs:lint --report` | 健康度体检（含评分 + 孤儿检测） | — |
| `pnpm run docs:dashboard` | 全局完成度统计 | — |
| `pnpm run docs:archive <变更名>` | 归档已完成变更（自动快照） | — |
| `pnpm run docs:archive --list` | 查看可归档变更 | — |
| `pnpm run docs:knowledge` | 从归档变更提取知识到 `_knowledge/` | `pulse knowledge`（输出到 Obsidian vault） |

## 变更生命周期

```
open → design → review → build → verify → done → archived
```

**治理模式**决定阶段流转方式（见 AGENTS.md 角色、门控与约束规则 → 四、治理模式）：

| 模式 | 说明 | 默认推荐 |
|------|------|---------|
| **auto** | 全自动流转，仅 CI 门控，跳过人工评审 | low 复杂度 |
| **hybrid** | 关键节点人工确认，其余自动 | medium 复杂度 |
| **manual** | 完整五角色评审门控 | high 复杂度 |

每个变更维护 `.pulse.yaml` 状态文件记录当前阶段和治理模式，支持断点恢复。
