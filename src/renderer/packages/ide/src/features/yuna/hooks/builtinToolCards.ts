// info 内置工具卡片构建逻辑（BUILTIN_SERVER_DEFS 展示数据 + builtinSettings 字段映射）
// info 前端不直接 import 主进程 defaults.ts（含工厂动态 import），此处静态声明展示清单
// info 字段清单与主进程 builtinSettings/BuiltinMcpSettings 保持一一对应

import type { BuiltinToolCard } from '../components/settings/tools/builtinTools.types';

// info 内置工具展示清单（与主进程 BUILTIN_SERVER_DEFS 顺序一致，factory 不下发前端）
export const BUILTIN_TOOL_CARDS: BuiltinToolCard[] = [
  {
    builtinId: 'builtin.sequentialthinking',
    name: 'sequentialthinking',
    displayName: '思维链',
    description: '动态反思式思维链工具，将复杂问题拆解为多步思维',
    autoStart: true,
    configFields: [],
  },
  {
    builtinId: 'builtin.fetch',
    name: 'fetch',
    displayName: '网页抓取',
    description: '抓取 URL 内容（html/markdown/txt/json），含 SSRF 防护',
    autoStart: true,
    configFields: [
      { key: 'fetch.timeoutMs', labelKey: 'settings.builtinTools.field.fetchTimeout', kind: 'number' },
      { key: 'fetch.maxContentLength', labelKey: 'settings.builtinTools.field.fetchMaxContent', kind: 'number' },
      { key: 'fetch.allowPrivateNetwork', labelKey: 'settings.builtinTools.field.fetchAllowPrivate', kind: 'switch' },
    ],
  },
  {
    builtinId: 'builtin.memory',
    name: 'memory',
    displayName: '记忆',
    description: '本地知识图谱（实体/关系/观察），持久化到文件',
    autoStart: true,
    configFields: [{ key: 'memory.graphFilePath', labelKey: 'settings.builtinTools.field.memoryGraphPath', kind: 'text' }],
  },
  {
    builtinId: 'builtin.filesystem',
    name: 'filesystem',
    displayName: '文件系统',
    description: '文件读写/编辑/删除/列表/glob/grep，含路径安全校验',
    autoStart: true,
    configFields: [{ key: 'filesystem.allowedRoots', labelKey: 'settings.builtinTools.field.fsRoots', kind: 'list' }],
  },
  {
    builtinId: 'builtin.skills',
    name: 'skills',
    displayName: '技能管理',
    description: '搜索、安装、卸载、创建和管理 AI 技能（Skills）',
    autoStart: true,
    configFields: [],
  },
  {
    builtinId: 'builtin.python',
    name: 'python',
    displayName: 'Python 执行',
    description: '在系统 Python 3 环境中执行 Python 代码',
    autoStart: true,
    configFields: [],
  },
  {
    builtinId: 'builtin.browser',
    name: 'browser',
    displayName: '浏览器',
    description: '控制内置浏览器进行页面导航、内容抓取、截图、执行 JS 等操作，支持多标签与隐私模式',
    autoStart: true,
    configFields: [],
  },
  {
    builtinId: 'builtin.workspace-memory',
    name: 'workspace-memory',
    displayName: '工作区记忆',
    description: '管理 Agent 工作区持久化记忆（CLAUDE.md 等）',
    autoStart: true,
    configFields: [],
  },
  {
    builtinId: 'builtin.builtin-tools',
    name: 'yuna-tools',
    displayName: '内置工具集',
    description: '网页搜索/抓取、知识库检索/读取/列表/管理、图像生成等内置能力',
    autoStart: true,
    configFields: [],
  },
  {
    builtinId: 'builtin.autonomy-tools',
    name: 'autonomy-tools',
    displayName: '自主工具',
    description: '定时任务管理（cron）、通知推送（notify）、Agent 配置读写（config）',
    autoStart: true,
    configFields: [],
  },
  {
    builtinId: 'builtin.cli-tools',
    name: 'cli-tools',
    displayName: 'CLI 工具',
    description: 'CLI 工具清单查看、搜索和安装管理',
    autoStart: true,
    configFields: [],
  },
  {
    builtinId: 'builtin.github',
    name: 'github',
    displayName: 'GitHub CLI',
    description: '通过本机 gh CLI 查询 PR/diff/CI 检查、Actions 运行、仓库概览与全局搜索（只读）',
    autoStart: false,
    configFields: [],
    // info 依赖本机 gh CLI，按需启用后才挂载到会话
    enableSwitch: true,
  },
  {
    builtinId: 'builtin.video-vision',
    name: 'video-vision',
    displayName: '视频理解',
    description:
      '视频理解工具族：video_probe 容器元数据、video_outline 全文件文字地图（零图片 token）、' +
      'video_storyboard 接触表+时间码索引、video_zoom 短窗口细看、video_read 讲座/录屏 OCR 转文字；B站链接直读',
    autoStart: false,
    configFields: [],
    // info 重计算能力（ffmpeg 解码/OCR）按需启用后才挂载到会话
    enableSwitch: true,
  },
  {
    builtinId: 'builtin.feed-scroll',
    name: 'feed-scroll',
    displayName: '内容聚合',
    description:
      '内容聚合工具族：feed_scroll 多源内容拉取（B站/知乎/掘金/HN 等 11 源，兴趣加权去重）、' +
      'feed_read 正文/热评/字幕/关键帧读取、grab_image 图片直链落盘（Referer+转码）、feed_history 浏览历史与兴趣画像、' +
      'feed_share 分享准备（封面落盘+记账）、feed_watch 定时刷（接入 Gateway cron）',
    autoStart: false,
    configFields: [],
    // info 外部 HTTP 拉取能力按需启用后才挂载到会话
    enableSwitch: true,
  },
  {
    builtinId: 'builtin.filee',
    name: 'filee',
    displayName: '文件转换',
    description:
      '文件转换工具族（依托 filee-cli）：263+ 格式离线转换（图片/PDF/Office 文档/电子书/音视频/压缩包/字体/3D/地理数据），' +
      '含 PDF 合并/拆分/压缩、压缩包解压/打包、文件夹监听自动转换；CLI 引擎需经设置面板或 filee_install 下载',
    autoStart: false,
    configFields: [],
    // info 本地转换能力按需启用后才挂载到会话（CLI 引擎需另行下载）
    enableSwitch: true,
  },
];

// info GitHub CLI 内置 server 稳定 id（面板启用开关按此定位）
export const GITHUB_BUILTIN_ID = 'builtin.github';

// info 网页搜索源卡片（provider 配置，含 deepseek 搜索 apiKey）
export const WEB_SEARCH_CARD_ID = 'web-search';

// info 从嵌套设置对象按点路径取值
export function pickSettingsValue(settings: Record<string, unknown>, key: string): unknown {
  const segments = key.split('.');
  let current: unknown = settings;
  for (const segment of segments) {
    if (typeof current !== 'object' || current === null) {
      return undefined;
    }
    current = (current as Record<string, unknown>)[segment];
  }
  return current;
}
