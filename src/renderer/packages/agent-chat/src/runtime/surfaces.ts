// surface 差异矩阵：每类使用端的默认形态、会话域与默认能力
import type {
  AgentChatFeatureType,
  AgentChatSurface,
  AgentChatVariant,
} from '../types/surface';

// 单个 surface 的预设
export interface AgentChatSurfacePreset {
  // 缺省形态
  variant: AgentChatVariant;
  // 缺省会话语义域
  featureType: AgentChatFeatureType;
  // 缺省是否支持打开工作区文件（true 表示宿主应注入 openFile）
  supportsOpenFile: boolean;
  // 缺省是否支持执行命令
  supportsRunCommand: boolean;
}

// 四类 surface 的预设表
export const AGENT_CHAT_SURFACE_PRESETS: Record<AgentChatSurface, AgentChatSurfacePreset> = {
  // 主窗口侧边栏：内置会话列表，文件打开由宿主覆写
  sidebar: {
    variant: 'full',
    featureType: 'app',
    supportsOpenFile: false,
    supportsRunCommand: true,
  },
  // IDE 编辑器：紧凑形态，文件打开与命令执行由 IDE 适配器承接
  ide: {
    variant: 'compact',
    featureType: 'app',
    supportsOpenFile: true,
    supportsRunCommand: true,
  },
  // 集成终端：紧凑形态，走 terminal 域（模式分流由 featureContext 驱动）
  terminal: {
    variant: 'compact',
    featureType: 'terminal',
    supportsOpenFile: false,
    supportsRunCommand: true,
  },
  // 浏览器侧栏：紧凑形态，走 browser 域（页面上下文由宿主注入）
  browser: {
    variant: 'compact',
    featureType: 'browser',
    supportsOpenFile: false,
    supportsRunCommand: false,
  },
};

// 解析 surface 预设：显式 variant 覆盖默认形态
export function resolveSurfacePreset(
  surface: AgentChatSurface,
  variant?: AgentChatVariant,
): AgentChatSurfacePreset {
  const base = AGENT_CHAT_SURFACE_PRESETS[surface];
  return variant ? { ...base, variant } : base;
}
