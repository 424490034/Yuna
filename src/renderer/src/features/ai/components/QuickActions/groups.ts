// info QuickActions 分组数据 — 提供欢迎屏默认快捷指令分组
// info 仅包含分组标题、快捷指令文案与实际 prompt 文本

// info 单条快捷指令
export interface QuickActionItem {
  // info 指令唯一标识
  key: string;
  // info 指令展示文案
  label: string;
  // info 点击后回填的实际 prompt 文本
  prompt: string;
}

// info 快捷指令分组
export interface QuickActionGroup {
  // info 分组唯一标识
  key: string;
  // info 分组标题
  title: string;
  // info 分组内的指令列表
  items: QuickActionItem[];
}

// info 默认分组 — 页面上下文场景的快捷指令
export const DEFAULT_QUICK_ACTION_GROUPS: QuickActionGroup[] = [
  {
    key: 'edge-quick-actions',
    title: '快捷操作',
    items: [
      {
        key: 'edge-quick-actions-1',
        label: '总结页面',
        prompt: '请总结当前页面的核心内容',
      },
      {
        key: 'edge-quick-actions-2',
        label: '翻译为中文',
        prompt: '请将当前页面的主要内容翻译为中文',
      },
      {
        key: 'edge-quick-actions-3',
        label: '要点提取',
        prompt: '请提取当前页面的要点，以列表形式呈现',
      },
      {
        key: 'edge-quick-actions-4',
        label: '链接清单',
        prompt: '请列出当前页面中的所有重要链接',
      },
      {
        key: 'edge-quick-actions-5',
        label: '关键词分析',
        prompt: '请分析当前页面的关键词和主题',
      },
    ],
  },
  {
    key: 'edge-feature-guide',
    title: '功能指南',
    items: [
      {
        key: 'edge-feature-guide-1',
        label: '整页分析',
        prompt: '点击工具栏的相机图标，AI 将获取整页内容进行分析',
      },
      {
        key: 'edge-feature-guide-2',
        label: '元素分析',
        prompt: '点击工具栏的靶心图标，选择页面元素让 AI 解读',
      },
      {
        key: 'edge-feature-guide-3',
        label: '自由对话',
        prompt: '直接输入问题，AI 基于当前页面上下文智能回答',
      },
    ],
  },
];
