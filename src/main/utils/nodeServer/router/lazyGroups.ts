// info 重路由组定义：首次命中时才加载模块与副进程初始化

import { LazyRouterGroup } from './lazyStrategy';

// info 加载 OpenClaw 组处理器
const loadOpenClawGroup = async () => {
  const [
    basics,
    room,
    member,
    role,
    agentBinding,
    message,
    company,
    task,
    mention,
    orchestration,
    summary,
    strategy,
    repo,
  ] = await Promise.all([
    import('./openclaw/basics'),
    import('./openclaw/groupChat/room'),
    import('./openclaw/groupChat/member'),
    import('./openclaw/groupChat/role'),
    import('./openclaw/groupChat/agentBinding'),
    import('./openclaw/groupChat/message'),
    import('./openclaw/groupChat/company'),
    import('./openclaw/groupChat/task'),
    import('./openclaw/groupChat/mention'),
    import('./openclaw/groupChat/orchestration'),
    import('./openclaw/groupChat/summary'),
    import('./openclaw/groupChat/strategy'),
    import('./openclaw/groupChat/repo'),
  ]);

  return {
    ...basics.default,
    ...room.groupChatRoomRoutes,
    ...member.groupChatMemberRoutes,
    ...role.groupChatRoleRoutes,
    ...agentBinding.groupChatAgentBindingRoutes,
    ...message.groupChatMessageRoutes,
    ...company.groupChatCompanyRoutes,
    ...task.groupChatTaskRoutes,
    ...mention.groupChatMentionRoutes,
    ...orchestration.groupChatOrchestrationRoutes,
    ...summary.groupChatSummaryRoutes,
    ...strategy.groupChatStrategyRoutes,
    ...repo.groupChatRepoRoutes,
  };
};

// info 加载壁纸组处理器
const loadWallpaperGroup = async () => {
  const [video, macosSettings, recording, ai] = await Promise.all([
    import('./wallpaper/video'),
    import('./wallpaper/macosSettings'),
    import('./wallpaper/recording'),
    import('./wallpaper/ai'),
  ]);

  return {
    ...video.default,
    ...macosSettings.default,
    ...recording.default,
    ...ai.default,
  };
};

// info 加载视频组处理器
const loadVideoGroup = async () => {
  const [format, clip, collection, compose] = await Promise.all([
    import('./videoFormat/basics'),
    import('./videoClip/basics'),
    import('./videoCollection/basics'),
    import('./videoCompose/basics'),
  ]);

  return {
    ...format.default,
    ...clip.default,
    ...collection.default,
    ...compose.default,
  };
};

// info 加载 Edge 浏览器组处理器
const loadEdgeGroup = async () => {
  const [bookmarks, history, settings, faviconCache, ai] = await Promise.all([
    import('./edge/bookmarks'),
    import('./edge/history'),
    import('./edge/settings'),
    import('./edge/faviconCache'),
    import('./edge/ai'),
  ]);

  return {
    ...bookmarks.default,
    ...history.default,
    ...settings.default,
    ...faviconCache.default,
    ...ai.default,
  };
};

// info 加载 Yuna 独立浏览器组处理器
const loadAsyncBrowserGroup = async () => {
  const module = await import('./asyncBrowser');

  return {
    ...module.asyncBrowserRouter,
  };
};

// info 加载 Yuna 独立窗口组处理器
const loadAsyncWindowGroup = async () => {
  const module = await import('./asyncWindow');

  return {
    ...module.asyncWindowRouter,
  };
};

// info 加载 ide-natives 原生 diff/token 组处理器
const loadIdeNativesGroup = async () => {
  const module = await import('./ai/ideNatives');

  return {
    ...module.default,
  };
};

// info 加载本地 LLM 组处理器：该组静态依赖 LocalLlmServiceRuntime（约 200KB），首次命中再加载
const loadLocalLlmGroup = async () => {
  const module = await import('./localLlm');

  return {
    ...module.default,
  };
};

// info 重路由组定义
export const lazyRouterGroups: LazyRouterGroup[] = [
  {
    name: 'openclaw',
    matchKey: (key) => key.startsWith('OpenClaw') || key.startsWith('ACP'),
    load: loadOpenClawGroup,
  },
  {
    name: 'wallpaper',
    matchKey: (key) =>
      key.startsWith('MacOS') ||
      key.startsWith('DesktopWallpaper') ||
      key.startsWith('WallpaperRecording') ||
      key.startsWith('WallpaperAI'),
    load: loadWallpaperGroup,
  },
  {
    name: 'video',
    matchKey: (key) => key.startsWith('Video'),
    load: loadVideoGroup,
  },
  {
    name: 'edge',
    matchKey: (key) => key.startsWith('Edge'),
    load: loadEdgeGroup,
  },
  {
    name: 'asyncBrowser',
    matchKey: (key) => key.startsWith('YunaBrowser'),
    load: loadAsyncBrowserGroup,
  },
  {
    name: 'asyncWindow',
    matchKey: (key) => key.startsWith('YunaWindow'),
    load: loadAsyncWindowGroup,
  },
  {
    name: 'ideNatives',
    matchKey: (key) => key.startsWith('IdeNatives'),
    load: loadIdeNativesGroup,
  },
  {
    name: 'localLlm',
    matchKey: (key) => key.startsWith('LocalLlm'),
    load: loadLocalLlmGroup,
  },
];
