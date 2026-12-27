# Yuna 文档

[返回 README](../../README.md) · [English](../en/README.md)

Yuna 把 coding agent、Super Agent 与本地模型工作台放进同一个桌面。这里不讨论实现细节，而是解释每项能力解决什么问题、适合谁、怎样组合，以及背后的产品设计取舍。

| 文档 | 你可以了解 |
| --- | --- |
| [coding agent：在工作区里完成工程任务](coding-agent.md) | 从打开项目到验收变更；意图识别、任务编排、对话管理、知识库与流程工具五个设计主题；知识库挂载、主动召回与回写审核；智能体团队、MCP、终端、Git、权限与边界 |
| [coding agent：会话、分支与上下文](coding-agent-conversation.md) | 模式如何表达意图；会话分支、回退，以及上下文压缩后模型还能看到什么 |
| [coding agent：团队、子任务与后台任务](coding-agent-collaboration.md) | 何时单干、何时组队；子代理、角色评审、任务板与后台长任务 |
| [coding agent：技能、插件、MCP 与规则](coding-agent-extensions.md) | 可复用方法、工具扩展、外部连接与项目约束如何各司其职 |
| [coding agent：权限、规则与执行边界](coding-agent-security.md) | 三档执行确认、工具权限规则、受限目录、成本预算与人工责任 |
| [coding agent：知识库、召回与回写](coding-agent-knowledge.md) | 知识库挂载、主动召回、回写审核，以及读写分离的授权方式 |
| [coding agent：工作区、编辑器与项目导航](coding-agent-workbench.md) | 多目录工作区、资源管理、标签页与拆分、快速打开、搜索与问题面板 |
| [coding agent：变更审阅、回退与 Git](coding-agent-review.md) | 差异审阅、待应用补丁、按块保留/撤销、暂存提交与三层回退的区别 |
| [coding agent：内置浏览器、页面预览与抓包](coding-agent-browser.md) | 页面预览与 Agent 交互、请求与 Hook 抓包、浏览器环境与授权边界 |
| [Super Agent：让助手持续工作](super-agent.md) | Bot、群聊、需求卡、项目、任务、电脑、资料库、技能、定时、事件、记忆与观测的完整工作方式 |
| [Super Agent 与 coding agent 的联动设计](super-agent-coding-agent.md) | 工作区绑定、交付证据、并发冲突、断线重试、人工审批状态与权限配置边界 |
| [本地模型：自己的模型，自己决定怎么用](local-models.md) | 模型从下载到上线的一生；编码、写作、冒险、逆向、文档问答、数据集、基准和兼容 API；本地与云端的边界 |
| [桌面、终端与随行 AI](desktop-and-assistant.md) | 桌面环境、动态壁纸、集成终端、随行 AI 与日常工具 |
| [随行 AI：终端、浏览器与壁纸窗口的侧栏](sidebar-ai.md) | 三种侧栏各自掌握什么上下文、如何分析代码与管理壁纸，以及共同的权限和边界 |
| [整体设计说明](design.md) | 为什么分成不同入口；哪些原则共通；可靠性、权限与扩展的思路 |
| [常见问题](faq.md) | 入口选择、模型与硬件、模块安装、离线与隐私、常见误解 |

> 文档描述的是产品想法与使用方式。界面、选项与可用能力可能随版本变化，以你正在使用的版本为准。

README 是产品总览；这个目录是希望进一步了解时再读的说明书。文档面向使用者与产品关注者，不包含实现层面的内部细节。
