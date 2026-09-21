/** mock 数据 — 会话线程与消息（形状与 ThreadInfo / ChatMessage 契约一致） */

/** mock 线程信息（threads:listAgentSidebar 返回值） */
export const mockThreads = [
  {
    id: 'thread-001',
    title: '初始化工作区',
    updatedAt: Date.parse('2026-09-01T10:00:00Z'),
    createdAt: Date.parse('2026-09-01T10:00:00Z'),
    previewCount: 2,
    hasUserMessages: true,
  },
  {
    id: 'thread-002',
    title: '讨论组件拆分方案',
    updatedAt: Date.parse('2026-09-02T08:30:00Z'),
    createdAt: Date.parse('2026-09-02T08:30:00Z'),
    previewCount: 2,
    hasUserMessages: true,
  },
  {
    id: 'thread-003',
    title: '排查构建报错',
    updatedAt: Date.parse('2026-09-02T09:15:00Z'),
    createdAt: Date.parse('2026-09-02T09:15:00Z'),
    previewCount: 0,
  },
];

/** mock 消息存储（threadId → ChatMessage[]，threads:messages 返回值） */
export const mockThreadMessages: Array<[string, { ok: boolean; messages: Array<{ role: 'user' | 'assistant'; content: string; parts?: Array<{ kind: string; text: string }> }> }]> = [
  [
    'thread-001',
    {
      ok: true,
      messages: [
        {
          role: 'user',
          content: '帮我初始化这个工作区的基本结构',
          parts: [{ kind: 'text', text: '帮我初始化这个工作区的基本结构' }],
        },
        {
          role: 'assistant',
          content: '已创建基础目录结构：src/、docs/、README.md 与 package.json。\n\n下一步建议：\n1. 补充 `src/index.ts` 入口\n2. 配置构建脚本',
        },
      ],
    },
  ],
  [
    'thread-002',
    {
      ok: true,
      messages: [
        {
          role: 'user',
          content: '这个页面组件太大了，怎么拆？',
          parts: [{ kind: 'text', text: '这个页面组件太大了，怎么拆？' }],
        },
        {
          role: 'assistant',
          content: '建议按职责拆分：\n\n- **壳层**：布局与导航\n- **面板**：业务展示\n- **hooks**：状态编排\n- **utils**：纯逻辑\n\n每个文件保持单一职责，控制在 250 行内。',
        },
      ],
    },
  ],
];
