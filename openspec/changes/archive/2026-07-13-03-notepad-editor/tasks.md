# 03 Notepad 编辑器（MD/TXT）— 任务分解

## 任务拆分

| 任务ID | 任务 | 状态 | 说明 |
| ------ | ---- | ---- | ---- |
| T01 | 新增 nodeServer 路由 + IPC（NotepadReadFile/WriteFile + ShowSaveDialog） | ✅ 完成 | nodeServer/router/notepad/basics.ts 已实现，IPC ShowSaveDialog 已注册 |
| T02 | 改造打开文件流程（nodeServer 读取 + createTab 携带内容） | ✅ 完成 | handleFileMenuClick 中 readFile + createTab 已实现 |
| T03 | 实现 TxtPage 编辑器（Monaco Editor 纯文本模式） | ✅ 完成 | Monaco Editor 纯文本模式，内容同步到 useDocumentTabs |
| T04 | 实现 MarkdownPage 块级编辑 + 实时预览（Typora 式） | ✅ 完成 | 内容拆块，编辑态 Monaco Editor + 预览态 ReactMarkdown |
| T05 | 实现保存/另存为/全部保存菜单功能 | ✅ 完成 | showSaveDialog 导入已添加，串联 nodeServer write-file + 标签页状态更新 |
| T06 | 绑定 Ctrl+S 快捷键 | ✅ 完成 | window keydown 事件监听 Ctrl+S/Cmd+S 触发保存 |
| T07 | 编辑器内容修改自动标记 isDirty（已由 useDocumentTabs 内置） | ✅ 无需操作 | updateTabContent 自动设置 isDirty: true |
| T08 | Markdown 预览块样式打磨（各块样式 + 编辑态指示） | ✅ 完成 | 标题/代码/引用/表格/列表样式完备，编辑态蓝色边框指示 |
| T09 | 测试与验收 | ✅ 完成 | TypeScript 类型检查通过，ESLint 0 errors |

## 依赖关系

```mermaid
graph TD
    T01 --> T02
    T01 --> T05
    T02 --> T03
    T02 --> T04
    T03 --> T05
    T04 --> T08
    T05 --> T06
    T03 --> T05
    T04 --> T05
    T05 --> T09
    T06 --> T09
    T08 --> T09
```

## 里程碑

| 里程碑 | 目标日期 | 状态 | 技术验证 |
| ------ | -------- | ---- | -------- |
| M1-通信层完成 | 2026-07-10 | ✅ | 已验证 — nodeServer 路由 + IPC 通信正常 |
| M2-编辑器可编辑 | 2026-07-10 | ✅ | 已验证 — TxtPage/MarkdownPage 可用 |
| M3-保存功能可用 | 2026-07-10 | ✅ | 已验证 — 保存/另存为/全部保存 + Ctrl+S 快捷键 |
| M4-MD 实时预览 | 2026-07-10 | ✅ | 已验证 — 块级编辑 + 预览渲染 |
| M5-全部功能完成 | 2026-07-10 | ✅ | 已验证 — 类型检查通过 |

## 技术债影响分析 — 2026-07-10

> 新建变更时必须执行。

- **已扫描技术债**：0
- **影响本期开发的**：无
- **无影响的技术债**：0
- **结论**：可启动

## 变更回顾

> 变更验收完成后追加。

### 数据统计

- 任务总数：9
- 完成数：9
- P0问题数：0
- 需求变更次数：1（追加 Markdown 实时预览）
