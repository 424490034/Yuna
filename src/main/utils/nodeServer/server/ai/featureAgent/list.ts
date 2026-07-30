// info 主 Agent 列表（只读，不可编辑/不可作为子智能体调用）
// info 返回 6 个 FeatureAgent 的展示信息：Desktop/Edge/Terminal/App/Wallpaper/System
import type { LogicFuncProps } from '../../../router';

// info 主 Agent 展示信息
export interface FeatureAgentListItem {
  // info 唯一标识
  id: string;
  // info 显示名称
  name: string;
  // info 功能描述
  description: string;
  // info 头像 emoji
  avatar: string;
  // info Feature 类型标识
  featureType: string;
  // info 当前状态（uninitialized/initializing/ready/error/destroyed）
  status: string;
}

// info 主 Agent 列表响应
export interface FeatureAgentListResponse {
  agents: FeatureAgentListItem[];
}

type RequestType = LogicFuncProps<void, void>;

// info 主 Agent 静态元数据（名称/描述/头像）
const FEATURE_AGENT_METADATA: Omit<FeatureAgentListItem, 'status'>[] = [
  {
    id: 'desktop',
    name: '桌面管理助手',
    description: '管理桌面布局、窗口、文件、快捷键等桌面环境操作',
    avatar: '🖥️',
    featureType: 'desktop',
  },
  {
    id: 'edge',
    name: '浏览器助手',
    description: '控制 Edge 浏览器执行页面导航、内容提取、表单填写等浏览器自动化操作',
    avatar: '🌐',
    featureType: 'edge',
  },
  {
    id: 'terminal',
    name: '终端助手',
    description: '在终端中执行命令、分析输出、协助开发调试等命令行操作',
    avatar: '💻',
    featureType: 'terminal',
  },
  {
    id: 'app',
    name: '通用助手',
    description: '通用 AI 助手，支持文件处理、翻译、知识问答等跨域任务',
    avatar: '🤖',
    featureType: 'app',
  },
  {
    id: 'wallpaper',
    name: '壁纸助手',
    description: '协助管理壁纸资源、推荐壁纸、匹配风格和生成关键词',
    avatar: '🖼️',
    featureType: 'wallpaper',
  },
  {
    id: 'system',
    name: '系统助手',
    description: '系统级 AI 助手，提供核心对话引擎和上下文管理',
    avatar: '⚙️',
    featureType: 'system',
  },
];

// info 各 Agent 单例 getter 函数（惰性创建，首次调用时实例化）
// info 尝试获取 Agent 实例来判定状态，不抛异常则认为就绪
function getAgentStatus(featureType: string): string {
  try {
    switch (featureType) {
      case 'edge': {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        const { getEdgeAiAgent } = require('../../../../aiRuntime/agents/EdgeAiAgent');
        getEdgeAiAgent();
        return 'ready';
      }
      case 'desktop': {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        const { getDesktopAiAgent } = require('../../../../aiRuntime/agents/DesktopAiAgent');
        getDesktopAiAgent();
        return 'ready';
      }
      case 'terminal': {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        const { getTerminalAiAgent } = require('../../../../aiRuntime/agents/TerminalAiAgent');
        getTerminalAiAgent();
        return 'ready';
      }
      case 'app': {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        const { getAppAiAgent } = require('../../../../aiRuntime/agents/AppAiAgent');
        getAppAiAgent();
        return 'ready';
      }
      case 'wallpaper': {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        const { getWallpaperAiAgent } = require('../../../../aiRuntime/agents/WallpaperAiAgent');
        getWallpaperAiAgent();
        return 'ready';
      }
      case 'system': {
        return 'ready';
      }
      default:
        return 'uninitialized';
    }
  } catch {
    return 'error';
  }
}

export default async function (_requestData: RequestType): Promise<FeatureAgentListResponse> {
  const agents: FeatureAgentListItem[] = FEATURE_AGENT_METADATA.map((meta) => ({
    ...meta,
    status: getAgentStatus(meta.featureType),
  }));

  return { agents };
}