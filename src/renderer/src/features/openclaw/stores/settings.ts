/**
 * 设置状态管理 Store
 * 纯内存状态管理，不包含持久化
 * 所有数据通过 apis/settings.ts hooks 从后端 API 获取
 */
import { create } from 'zustand';
import {
  getWorkspaceDisplayLabel,
  isDefaultWorkspacePath,
  normalizeWorkspacePath,
} from '../lib/workspace-context';
import { DEFAULT_WORKSPACE_CWD, MAX_RECENT_WORKSPACES } from '../../../../../main/utils/openclaw/shared/workspace';

type Theme = 'light' | 'dark' | 'system';

/* 设置状态接口 */
interface SettingsState {
  /* 设置加载状态 */
  settingsLoading: boolean;
  /* 主题 */
  theme: Theme;
  /* 网关自动启动 */
  gatewayAutoStart: boolean;
  /* 网关端口 */
  gatewayPort: number;
  /* 代理启用 */
  proxyEnabled: boolean;
  /* 代理服务器 */
  proxyServer: string;
  /* HTTP 代理服务器 */
  proxyHttpServer: string;
  /* HTTPS 代理服务器 */
  proxyHttpsServer: string;
  /* 全局代理服务器 */
  proxyAllServer: string;
  /* 代理绕过规则 */
  proxyBypassRules: string;
  /* 侧边栏折叠 */
  sidebarCollapsed: boolean;
  /* 开发者模式 */
  devModeUnlocked: boolean;
  /* Workspace 标签（按规范化路径记录用户自定义显示名） */
  workspaceLabels: Record<string, string>;
  /* 当前聊天工作区路径 */
  chatWorkspacePath: string | undefined;
  /* 最近工作区路径列表（最多 10 条，最近优先） */
  recentWorkspacePaths: string[];
  /* 设置完成标记 */
  setupComplete: boolean;
  /* 设置加载状态 */
  setSettingsLoading: (loading: boolean) => void;
  /* 从后端加载设置 */
  loadSettings: (settings: Partial<SettingsState>) => void;
  /* 设置主题 */
  setTheme: (theme: Theme) => void;
  /* 设置网关自动启动 */
  setGatewayAutoStart: (value: boolean) => void;
  /* 设置网关端口 */
  setGatewayPort: (port: number) => void;
  /* 设置代理启用 */
  setProxyEnabled: (value: boolean) => void;
  /* 设置代理服务器 */
  setProxyServer: (value: string) => void;
  /* 设置 HTTP 代理 */
  setProxyHttpServer: (value: string) => void;
  /* 设置 HTTPS 代理 */
  setProxyHttpsServer: (value: string) => void;
  /* 设置全局代理 */
  setProxyAllServer: (value: string) => void;
  /* 设置代理绕过规则 */
  setProxyBypassRules: (value: string) => void;
  /* 设置侧边栏折叠 */
  setSidebarCollapsed: (value: boolean) => void;
  /* 设置开发者模式 */
  setDevModeUnlocked: (value: boolean) => void;
  /* 设置 workspace 标签（持久化由后端处理） */
  setWorkspaceLabel: (workspacePath: string, label: string) => void;
  /* 设置当前聊天工作区路径 */
  setChatWorkspacePath: (path: string | undefined) => void;
  /* 添加最近工作区路径（去重，最多保留 10 条，新路径添加到最前） */
  addRecentWorkspacePath: (path: string) => void;
  /* 移除最近工作区路径 */
  removeRecentWorkspacePath: (path: string) => void;
  /* 标记设置完成 */
  markSetupComplete: () => void;
  /* 重置设置 */
  resetSettings: () => void;
}

/* 获取当前环境的 Gateway 默认端口 */
const getDefaultGatewayPort = (): number => {
  const env = (process.env.NODE_ENV ?? 'production').toLowerCase();
  return env === 'development' ? 15789 : 18789;
};

/* 默认设置值 */
const defaultSettings: Pick<
  SettingsState,
  | 'settingsLoading'
  | 'theme'
  | 'gatewayAutoStart'
  | 'gatewayPort'
  | 'proxyEnabled'
  | 'proxyServer'
  | 'proxyHttpServer'
  | 'proxyHttpsServer'
  | 'proxyAllServer'
  | 'proxyBypassRules'
  | 'sidebarCollapsed'
  | 'devModeUnlocked'
  | 'workspaceLabels'
  | 'chatWorkspacePath'
  | 'recentWorkspacePaths'
  | 'setupComplete'
> = {
  settingsLoading: true,
  theme: 'system' as Theme,
  gatewayAutoStart: false,
  gatewayPort: getDefaultGatewayPort(),
  proxyEnabled: false,
  proxyServer: '',
  proxyHttpServer: '',
  proxyHttpsServer: '',
  proxyAllServer: '',
  proxyBypassRules: '<local>;localhost;127.0.0.1;::1',
  sidebarCollapsed: false,
  devModeUnlocked: false,
  workspaceLabels: {},
  chatWorkspacePath: undefined,
  recentWorkspacePaths: [],
  setupComplete: false,
};

export const useSettingsStore = create<SettingsState>()((set) => ({
  ...defaultSettings,

  /* 设置加载状态 */
  setSettingsLoading: (settingsLoading) => {
    set({ settingsLoading });
  },

  /* 从后端加载设置 */
  loadSettings: (settings) => {
    set((state) => ({
      ...state,
      ...settings,
      settingsLoading: false,
    }));
  },

  /* 设置主题 */
  setTheme: (theme) => {
    set({ theme });
  },

  /* 设置网关自动启动 */
  setGatewayAutoStart: (gatewayAutoStart) => {
    set({ gatewayAutoStart });
  },

  /* 设置网关端口 */
  setGatewayPort: (gatewayPort) => {
    set({ gatewayPort });
  },

  setProxyEnabled: (proxyEnabled) => set({ proxyEnabled }),
  setProxyServer: (proxyServer) => set({ proxyServer }),
  setProxyHttpServer: (proxyHttpServer) => set({ proxyHttpServer }),
  setProxyHttpsServer: (proxyHttpsServer) => set({ proxyHttpsServer }),
  setProxyAllServer: (proxyAllServer) => set({ proxyAllServer }),
  setProxyBypassRules: (proxyBypassRules) => set({ proxyBypassRules }),
  setSidebarCollapsed: (sidebarCollapsed) => set({ sidebarCollapsed }),

  /* 设置开发者模式 */
  setDevModeUnlocked: (devModeUnlocked) => {
    set({ devModeUnlocked });
  },

  setWorkspaceLabel: (workspacePath, label) => {
    const normalizedPath = workspacePath.trim();
    const normalizedLabel = label.trim();
    if (!normalizedPath || !normalizedLabel) return;
    set((state) => ({
      workspaceLabels: {
        ...state.workspaceLabels,
        [normalizedPath]: normalizedLabel,
      },
    }));
  },

  /* 移除 workspace（清理关联状态，重置到默认 workspace） */
  removeWorkspace: async (workspacePath: string) => {
    const target = normalizeWorkspacePath(workspacePath);
    if (!target) return;
    const isTarget = (candidate: string) => normalizeWorkspacePath(candidate) === target;
    const state = useSettingsStore.getState();
    const resetsGlobalWorkspace = isTarget(state.chatWorkspacePath ?? '');
    const recentWorkspacePaths = state.recentWorkspacePaths.filter((entry) => !isTarget(entry));
    if (
      resetsGlobalWorkspace
      && !recentWorkspacePaths.some((entry) => normalizeWorkspacePath(entry) === DEFAULT_WORKSPACE_CWD)
    ) {
      recentWorkspacePaths.unshift(DEFAULT_WORKSPACE_CWD);
    }
    const workspaceLabels = Object.fromEntries(
      Object.entries(state.workspaceLabels).filter(([path]) => !isTarget(path)),
    );
    const patch = {
      chatWorkspacePath: resetsGlobalWorkspace ? DEFAULT_WORKSPACE_CWD : state.chatWorkspacePath,
      recentWorkspacePaths,
      workspaceLabels,
    };
    set(patch);
  },

  setChatWorkspacePath: (chatWorkspacePath) => {
    /* 规范化工作区路径，空值回退到默认工作区 */
    const normalized = normalizeWorkspacePath(chatWorkspacePath) ?? DEFAULT_WORKSPACE_CWD;
    set((state) => {
      /* 按规范化路径去重后，将新路径置于列表最前，最多保留 MAX_RECENT_WORKSPACES 条 */
      const recentWorkspacePaths = [
        normalized,
        ...state.recentWorkspacePaths.filter(
          (entry) => normalizeWorkspacePath(entry) !== normalized,
        ),
      ].slice(0, MAX_RECENT_WORKSPACES);
      /* 若该工作区尚无自定义标签且非默认工作区，则自动推导一个显示标签 */
      const existingLabel = state.workspaceLabels[normalized]?.trim()
        || (chatWorkspacePath ? state.workspaceLabels[chatWorkspacePath.trim()]?.trim() : '');
      const workspaceLabels = !isDefaultWorkspacePath(normalized) && !existingLabel
        ? {
          ...state.workspaceLabels,
          [normalized]: getWorkspaceDisplayLabel(
            normalized,
            '',
            state.workspaceLabels,
            [...state.recentWorkspacePaths, normalized],
          ),
        }
        : state.workspaceLabels;

      return { chatWorkspacePath: normalized, recentWorkspacePaths, workspaceLabels };
    });
  },

  /* 添加最近工作区路径：去重、新路径移到最前、最多保留 10 条 */
  addRecentWorkspacePath: (path) => {
    set((state) => {
      const normalizedPath = path.trim();
      if (!normalizedPath) return state;
      /* 过滤掉已存在的路径，再将新路径添加到最前 */
      const filtered = state.recentWorkspacePaths.filter(
        (p) => p !== normalizedPath,
      );
      return {
        recentWorkspacePaths: [normalizedPath, ...filtered].slice(0, 10),
      };
    });
  },

  /* 移除最近工作区路径 */
  removeRecentWorkspacePath: (path) => {
    set((state) => ({
      recentWorkspacePaths: state.recentWorkspacePaths.filter(
        (p) => p !== path,
      ),
    }));
  },

  markSetupComplete: () => set({ setupComplete: true }),
  resetSettings: () => set(defaultSettings),
}));
