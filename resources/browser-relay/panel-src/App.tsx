// info 侧栏 React 版根组件：连接 worker 端口、维护时间线与会话、渲染头部/转录/输入
import { CalendarClock, History, Plus, Settings, SquarePen, Zap } from 'lucide-react';
import type { KeyboardEvent as ReactKeyboardEvent } from 'react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  ActiveTabInfo,
  CaptureResult,
  CapturedImage,
  PanelFrame,
  PanelModel,
  PanelPastSession,
  PanelTheme,
  Shortcut,
} from './types';
import { WorkerPort, loadPanelStore, savePanelStore } from './port';
import { composePrompt, filterModels, groupModels, tabContextTag, type TabChip } from './composer';
import { describeStep as describeTeachStep, generateTutorial, type TeachStep } from './tutorial';
import { encodeGif, encodeGifOffscreen } from './gifExport';
import { Editor, type EditorHandle } from './editor';
import {
  Menu,
  type MenuEntry,
  type MenuHandle,
  useEscapeListener,
} from './ui';
import { ShortcutSheet, type ShortcutDraft } from './shortcut';
import { SettingsSheet } from './settings';
import { SessionList } from './sessions';
import { Transcript } from './transcript';
import { Lightbox, Thumb, type LightboxImage } from './media';
import { buildTimeline, type TimelineEvent } from './timeline';
import type { Point } from './describe';
import {
  applyTheme,
  createId,
  DEFAULT_SUGGESTIONS,
  setWorkerWriter,
  sortShortcuts,
  useSettings,
  useShortcuts,
  useSuggestions,
} from './storage';
import { scheduleCaption } from './schedule';

/** 建立会话等待超时（毫秒） */
const SESSION_TIMEOUT_MS = 15000;

/** 待发送回合快照（生成中排队，收尾后自动发送） */
interface QueuedSend {
  /** 气泡展示文本 */
  displayText: string;
  /** 实际发送文本（含标签上下文与展开后的 chip） */
  sendText: string;
  /** 模型键（空串表示会话默认） */
  model: string;
  /** 截图附件 */
  images: CapturedImage[];
  /** 上传图片附件 */
  uploads: CapturedImage[];
}

/** 侧栏对话根组件 */
export function App() {
  /** 时间线事件流（转录的规范来源） */
  const [events, setEvents] = useState<TimelineEvent[]>([]);
  /** 是否生成中 */
  const [working, setWorking] = useState(false);
  /** 生成中排队的待发送回合 */
  const [queue, setQueue] = useState<QueuedSend[]>([]);
  /** 后台连接状态 */
  const [connected, setConnected] = useState(false);
  /** 专属工作区根 */
  const [workspace, setWorkspace] = useState('');
  /** 可用模型 */
  const [models, setModels] = useState<PanelModel[]>([]);
  /** 选中的模型键 */
  const [modelKey, setModelKey] = useState('');
  /** 模型搜索词 */
  const [modelQuery, setModelQuery] = useState('');
  /** 标签上下文 chips */
  const [chips, setChips] = useState<TabChip[]>([]);
  /** 暂存截图（随下条消息发送） */
  const [pendingImage, setPendingImage] = useState<CapturedImage | null>(null);
  /** 暂存截图的点击点 */
  const [pendingPoint, setPendingPoint] = useState<Point | null>(null);
  /** 上传图片 */
  const [pendingUploads, setPendingUploads] = useState<CapturedImage[]>([]);
  /** 截图进行中 */
  const [capturing, setCapturing] = useState(false);
  /** 图片预览 */
  const [preview, setPreview] = useState<LightboxImage | null>(null);
  /** 教学录制步骤 */
  const [teachSteps, setTeachSteps] = useState<TeachStep[]>([]);
  /** 是否录制中 */
  const [recording, setRecording] = useState(false);
  /** 生成的教程文本 */
  const [tutorial, setTutorial] = useState('');
  /** 教学请求进行中 */
  const [teachBusy, setTeachBusy] = useState(false);
  /** 是否已完成持久化恢复 */
  const [hydrated, setHydrated] = useState(false);
  /** 历史会话 */
  const [pastSessions, setPastSessions] = useState<PanelPastSession[]>([]);
  /** 历史加载中 */
  const [historyLoading, setHistoryLoading] = useState(false);
  /** 当前恢复的历史会话 id */
  const [activePastId, setActivePastId] = useState('');
  /** 是否展开历史会话 */
  const [showHistory, setShowHistory] = useState(false);
  /** 是否展开设置 */
  const [showSettings, setShowSettings] = useState(false);
  /** 快捷指令编辑草稿（null 表示关闭） */
  const [shortcutDraft, setShortcutDraft] = useState<ShortcutDraft | null>(null);
  /** 错误提示 */
  const [error, setError] = useState('');
  /** 输入框是否为空 */
  const [composerEmpty, setComposerEmpty] = useState(true);
  /** 光标处斜杠查询 */
  const [slashQuery, setSlashQuery] = useState<string | null>(null);
  /** 斜杠菜单是否被手动关闭 */
  const [slashDismissed, setSlashDismissed] = useState(false);
  /** 当前活动站点主机名 */
  const [activeHost, setActiveHost] = useState('');
  /** 是否正在录制 GIF */
  const [gifRecording, setGifRecording] = useState(false);
  /** 已录制 GIF 帧数 */
  const [gifFrameCount, setGifFrameCount] = useState(0);

  /** 设置存储 */
  const settings = useSettings();
  /** 快捷指令存储 */
  const shortcuts = useShortcuts();
  /** 站点建议词存储 */
  const suggestions = useSuggestions();

  /** worker 端口引用 */
  const portRef = useRef<WorkerPort | null>(null);
  /** 当前会话键 */
  const sessionKeyRef = useRef('');
  /** 等待 ready 的解析器 */
  const readyWaitersRef = useRef<Array<(key: string) => void>>([]);
  /** 气泡自增 id */
  const idRef = useRef(0);
  /** 录制中标志（供事件回调读取） */
  const recordingRef = useRef(false);
  /** 上传文件输入引用 */
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  /** 队列排空进行中标志（防重入） */
  const queueDrainingRef = useRef(false);
  /** 队列镜像（供事件回调读取最新队列） */
  const queueRef = useRef<QueuedSend[]>([]);
  /** 最近应用的主题（用于持久化与首帧） */
  const lastThemeRef = useRef<PanelTheme | null>(null);
  /** 输入编辑器句柄 */
  const editorRef = useRef<EditorHandle | null>(null);
  /** 斜杠菜单句柄 */
  const slashMenuRef = useRef<MenuHandle | null>(null);
  /** 已应用过的设置主题 */
  const appliedThemeRef = useRef('');
  /** 用户显式选择的主题（非 system 时优先于 IDE 帧主题） */
  const userThemeRef = useRef<'system' | 'light' | 'dark'>('system');
  /** 浮层设置是否已初始化 */
  const overlayInitRef = useRef(false);
  /** 是否已探测活动站点 */
  const hostProbedRef = useRef(false);
  /** GIF 帧缓冲 */
  const gifFramesRef = useRef<Array<{ data: Uint8ClampedArray; width: number; height: number }>>([]);
  /** GIF 录制定时器 */
  const gifTimerRef = useRef<number | null>(null);
  /** GIF 录制中标志 */
  const gifRecordingRef = useRef(false);

  /** 全局 Esc 监听 */
  useEscapeListener();

  /** 生成下一条 id */
  const nextId = useCallback((prefix: string): string => {
    idRef.current += 1;
    return `${prefix}-${idRef.current}`;
  }, []);

  /** 录制步骤到达（仅录制中收集） */
  const handleTeachStep = useCallback((step: unknown) => {
    if (!recordingRef.current) {
      return;
    }
    setTeachSteps((prev) => [...prev, step as TeachStep]);
  }, []);

  /** 追加正文/思考增量 */
  const appendDelta = useCallback(
    (text: string, thinking: boolean) => {
      const id = nextId(thinking ? 'th' : 'r');
      setEvents((prev) => {
        const last = prev[prev.length - 1];
        if (thinking) {
          if (last?.kind === 'thinking') {
            return [...prev.slice(0, -1), { ...last, text: last.text + text }];
          }
          return [...prev, { id, kind: 'thinking', text }];
        }
        if (last?.kind === 'reply' && last.streaming) {
          return [...prev.slice(0, -1), { ...last, text: last.text + text }];
        }
        return [...prev, { id, kind: 'reply', text, streaming: true }];
      });
    },
    [nextId],
  );

  /** 追加/更新一个工具步骤 */
  const appendTool = useCallback(
    (frame: Extract<PanelFrame, { op: 'tool' }>) => {
      const stepId = frame.id ?? nextId('t');
      setEvents((prev) => {
        if (frame.status === 'call') {
          return [
            ...prev,
            {
              id: stepId,
              kind: 'step',
              name: frame.name,
              args: frame.args,
              intent: frame.intent,
              status: 'running',
            },
          ];
        }
        const list = prev.slice();
        for (let index = list.length - 1; index >= 0; index -= 1) {
          const item = list[index];
          if (item.kind === 'step' && item.status === 'running' && (frame.id === undefined || item.id === frame.id)) {
            list[index] = {
              ...item,
              status: frame.status === 'result' ? (frame.error ? 'error' : 'done') : 'running',
              ...(frame.error ? { error: frame.error } : {}),
            };
            break;
          }
        }
        return list;
      });
    },
    [nextId],
  );

  /** 收尾当前回合 */
  const finishTurn = useCallback(
    (status: 'completed' | 'aborted') => {
      const stopId = nextId('stop');
      setEvents((prev) => {
        const list = prev.map((item) => (item.kind === 'reply' && item.streaming ? { ...item, streaming: false } : item));
        if (status === 'aborted') {
          list.push({ id: stopId, kind: 'stopped', reason: 'aborted' });
        }
        return list;
      });
      setWorking(false);
    },
    [nextId],
  );

  /** 回合失败 */
  const failTurn = useCallback(
    (message: string) => {
      const stopId = nextId('stop');
      setEvents((prev) => {
        const list = prev.map((item) => (item.kind === 'reply' && item.streaming ? { ...item, streaming: false } : item));
        list.push({ id: stopId, kind: 'stopped', reason: 'error', message });
        return list;
      });
      setWorking(false);
      setError(message);
    },
    [nextId],
  );

  /** 应用帧主题到文档 */
  const applyFrameTheme = useCallback((theme: PanelTheme | undefined) => {
    if (!theme) {
      return;
    }
    lastThemeRef.current = theme;
    // info 用户显式选择主题时，IDE 帧主题只记录不覆盖
    if (userThemeRef.current !== 'system') {
      return;
    }
    const root = document.documentElement;
    root.setAttribute('data-theme', theme.mode);
    if (theme.accent) {
      root.style.setProperty('--void-accent', theme.accent);
    } else {
      root.style.removeProperty('--void-accent');
    }
    if (theme.background) {
      root.style.setProperty('--void-bg-0', theme.background);
    } else {
      root.style.removeProperty('--void-bg-0');
    }
    if (theme.foreground) {
      root.style.setProperty('--void-fg-0', theme.foreground);
    } else {
      root.style.removeProperty('--void-fg-0');
    }
  }, []);

  /** 处理一条主进程回推帧 */
  const applyFrame = useCallback(
    (frame: PanelFrame) => {
      switch (frame.op) {
        case 'ready':
          sessionKeyRef.current = frame.sessionKey;
          if (frame.workspaceRoot) {
            setWorkspace(frame.workspaceRoot);
          }
          if (Array.isArray(frame.models)) {
            setModels(frame.models);
          }
          applyFrameTheme(frame.theme);
          readyWaitersRef.current.splice(0).forEach((resolve) => resolve(frame.sessionKey));
          return;
        case 'theme':
          applyFrameTheme(frame);
          return;
        case 'models':
          setModels(frame.models);
          return;
        case 'pastSessions':
          setPastSessions(frame.sessions);
          setHistoryLoading(false);
          return;
        case 'delta':
          appendDelta(frame.text, frame.kind === 'thinking');
          return;
        case 'tool':
          appendTool(frame);
          return;
        case 'done': {
          const aborted = frame.status === 'aborted';
          finishTurn(aborted ? 'aborted' : 'completed');
          // info 中止时取回未发送队列到输入框
          if (aborted && queueRef.current.length > 0) {
            const pending = queueRef.current;
            setQueue([]);
            editorRef.current?.prepend(pending.map((item) => item.displayText).join('\n'));
          }
          return;
        }
        case 'error':
          failTurn(frame.message);
          return;
        default:
          return;
      }
    },
    [appendDelta, appendTool, finishTurn, failTurn, applyFrameTheme],
  );

  /** 建立连接并拉取模型目录 */
  useEffect(() => {
    const port = new WorkerPort(applyFrame, setConnected, handleTeachStep);
    portRef.current = port;
    port.connect();
    setWorkerWriter((key, value) => {
      portRef.current?.request({ op: 'panelData', action: 'set', key, value }).catch(() => undefined);
    });
    port
      .request({ op: 'models' })
      .then((result) => {
        if (Array.isArray(result)) {
          setModels(result as PanelModel[]);
        }
      })
      .catch(() => undefined);
    return () => {
      setWorkerWriter(null);
      portRef.current = null;
    };
  }, [applyFrame, handleTeachStep]);

  /** 恢复持久化时间线、模型与主题（仅一次） */
  useEffect(() => {
    let cancelled = false;
    loadPanelStore()
      .then((stored) => {
        if (cancelled || !stored) {
          return;
        }
        const storedEvents = Array.isArray(stored.events) ? (stored.events as TimelineEvent[]) : null;
        if (storedEvents && storedEvents.length > 0) {
          setEvents(storedEvents);
        } else if (Array.isArray(stored.messages)) {
          setEvents(messagesToEvents(stored.messages as Array<Record<string, unknown>>));
        }
        if (typeof stored.modelKey === 'string') {
          setModelKey(stored.modelKey);
        }
        if (stored.theme && typeof stored.theme === 'object') {
          lastThemeRef.current = stored.theme as PanelTheme;
        }
      })
      .catch(() => undefined)
      .finally(() => {
        if (!cancelled) {
          setHydrated(true);
        }
      });
    return () => {
      cancelled = true;
    };
  }, []);

  /** 变更后延迟持久化时间线、消息镜像与模型 */
  useEffect(() => {
    if (!hydrated) {
      return;
    }
    const timer = setTimeout(() => {
      void savePanelStore({
        events,
        messages: eventsToMessages(events),
        modelKey,
        theme: lastThemeRef.current,
      });
    }, 200);
    return () => clearTimeout(timer);
  }, [events, modelKey, hydrated]);

  /** 应用用户设置的主题 */
  useEffect(() => {
    if (!settings.ready) {
      return;
    }
    const theme = settings.value.theme;
    userThemeRef.current = theme;
    if (appliedThemeRef.current === theme) {
      return;
    }
    appliedThemeRef.current = theme;
    if (theme === 'system') {
      // info 跟随系统时回落到当前 IDE 帧主题，无帧主题才移除属性
      if (lastThemeRef.current) {
        applyFrameTheme(lastThemeRef.current);
      } else {
        applyTheme('system');
      }
    } else {
      applyTheme(theme);
    }
  }, [settings.ready, settings.value.theme, applyFrameTheme]);

  /** 设置里的浮层开关实际生效（跳过首次加载） */
  useEffect(() => {
    if (!settings.ready) {
      return;
    }
    if (!overlayInitRef.current) {
      overlayInitRef.current = true;
      return;
    }
    const port = portRef.current;
    if (!port) {
      return;
    }
    void (async () => {
      try {
        const windowId = await port.currentWindowId();
        const tab = (await port.request({ op: 'activeTab', windowId })) as ActiveTabInfo | null;
        const tabId = tab && typeof tab.tabId === 'number' ? tab.tabId : null;
        if (tabId === null) {
          return;
        }
        await port.request({ op: 'overlay', tabId, action: settings.value.overlay.enabled ? 'show' : 'hide' });
      } catch {
        // info 浮层不可用时静默忽略
      }
    })();
  }, [settings.ready, settings.value.overlay.enabled]);

  /** 有站点建议词时探测当前站点主机 */
  useEffect(() => {
    if (hostProbedRef.current || Object.keys(suggestions.value).length === 0) {
      return;
    }
    hostProbedRef.current = true;
    const port = portRef.current;
    if (!port) {
      return;
    }
    void (async () => {
      try {
        const windowId = await port.currentWindowId();
        const tab = (await port.request({ op: 'activeTab', windowId })) as ActiveTabInfo | null;
        if (tab?.url) {
          setActiveHost(new URL(tab.url).host);
        }
      } catch {
        // info 无法解析站点时忽略
      }
    })();
  }, [suggestions.value]);

  /** 同步队列镜像 */
  useEffect(() => {
    queueRef.current = queue;
  }, [queue]);

  /** 确保会话已建立，返回会话键 */
  const ensureSession = useCallback((): Promise<string> => {
    if (sessionKeyRef.current) {
      return Promise.resolve(sessionKeyRef.current);
    }
    const port = portRef.current;
    if (!port) {
      return Promise.reject(new Error('后台服务未连接'));
    }
    return new Promise<string>((resolve, reject) => {
      readyWaitersRef.current.push(resolve);
      const timer = setTimeout(() => {
        const list = readyWaitersRef.current;
        const index = list.indexOf(resolve);
        if (index >= 0) {
          list.splice(index, 1);
          reject(new Error('建立会话超时'));
        }
      }, SESSION_TIMEOUT_MS);
      port
        .request({ op: 'open', title: '浏览器对话', cwd: settings.value.defaultCwd })
        .catch((openError: unknown) => {
          clearTimeout(timer);
          reject(openError instanceof Error ? openError : new Error(String(openError)));
        });
    });
  }, [settings.value.defaultCwd]);

  /** 由当前输入构建待发送回合快照 */
  const buildPayload = useCallback((): QueuedSend | null => {
    const content = editorRef.current?.read((id) => shortcuts.value.find((item) => item.id === id)?.prompt);
    const text = content?.expanded.trim() ?? '';
    if (!text) {
      return null;
    }
    const tags = chips.map((chip) => tabContextTag(chip)).filter((tag) => tag.length > 0);
    return {
      displayText: content?.display ?? text,
      sendText: composePrompt(tags, text),
      model: modelKey,
      images: pendingImage ? [pendingImage] : [],
      uploads: pendingUploads,
    };
  }, [chips, modelKey, pendingImage, pendingUploads, shortcuts.value]);

  /** 发送一个回合快照 */
  const dispatch = useCallback(
    async (payload: QueuedSend): Promise<void> => {
      const port = portRef.current;
      if (!port) {
        setError('后台服务未连接');
        return;
      }
      setError('');
      setWorking(true);
      setEvents((prev) => [...prev, { id: nextId('u'), kind: 'user', text: payload.displayText }]);
      try {
        const sessionKey = await ensureSession();
        await port.request({
          op: 'send',
          sessionKey,
          text: payload.sendText,
          ...(payload.model ? { model: payload.model } : {}),
          ...(payload.images.length > 0 ? { images: payload.images } : {}),
          ...(payload.uploads.length > 0 ? { uploads: payload.uploads } : {}),
        });
      } catch (sendError) {
        setWorking(false);
        setError(sendError instanceof Error ? sendError.message : String(sendError));
      }
    },
    [ensureSession, nextId],
  );

  /** 清空输入附件并清空编辑器 */
  const clearComposer = useCallback(() => {
    editorRef.current?.clear();
    setPendingImage(null);
    setPendingPoint(null);
    setPendingUploads([]);
  }, []);

  /** 提交输入（空闲时直接发送） */
  const send = useCallback(async () => {
    if (working) {
      return;
    }
    const payload = buildPayload();
    if (!payload) {
      return;
    }
    clearComposer();
    await dispatch(payload);
  }, [working, buildPayload, dispatch, clearComposer]);

  /** 生成中排队（收尾后自动发送） */
  const enqueue = useCallback(() => {
    const payload = buildPayload();
    if (!payload) {
      return;
    }
    setQueue((prev) => [...prev, payload]);
    clearComposer();
  }, [buildPayload, clearComposer]);

  /** 队列排空：空闲且有排队回合时自动发送队首 */
  useEffect(() => {
    if (working || queueDrainingRef.current || queue.length === 0) {
      return;
    }
    const head = queue[0];
    if (!head) {
      return;
    }
    queueDrainingRef.current = true;
    setQueue((prev) => prev.slice(1));
    void dispatch(head).finally(() => {
      queueDrainingRef.current = false;
    });
  }, [working, queue, dispatch]);

  /** 截取当前标签并暂存 */
  const capture = useCallback(async () => {
    const port = portRef.current;
    if (!port) {
      setError('后台服务未连接');
      return;
    }
    setCapturing(true);
    setError('');
    try {
      const windowId = await port.currentWindowId();
      const tab = (await port.request({ op: 'activeTab', windowId })) as ActiveTabInfo | null;
      const tabId = tab && typeof tab.tabId === 'number' ? tab.tabId : null;
      if (tabId === null) {
        setError('当前窗口没有活动标签');
        return;
      }
      const result = (await port.request({ op: 'capture', tabId, mode: 'viewport' })) as CaptureResult | null;
      const image = result?.image;
      if (image && typeof image.data === 'string' && typeof image.mimeType === 'string') {
        setPendingImage({ data: image.data, mimeType: image.mimeType });
        setPendingPoint(null);
      }
    } catch (captureError) {
      setError(captureError instanceof Error ? captureError.message : String(captureError));
    } finally {
      setCapturing(false);
    }
  }, []);

  /** 框选/元素截图（拾取后按区域截图） */
  const regionCapture = useCallback(async (mode: 'region' | 'element') => {
    const port = portRef.current;
    if (!port) {
      setError('后台服务未连接');
      return;
    }
    setCapturing(true);
    setError('');
    try {
      const windowId = await port.currentWindowId();
      const tab = (await port.request({ op: 'activeTab', windowId })) as ActiveTabInfo | null;
      const tabId = tab && typeof tab.tabId === 'number' ? tab.tabId : null;
      if (tabId === null) {
        setError('当前窗口没有活动标签');
        return;
      }
      const picked = (await port.request({ op: 'pick', tabId, mode })) as {
        rect?: { x: number; y: number; width: number; height: number };
        viewport?: { width: number; height: number };
      } | null;
      if (!picked || !picked.rect) {
        // info 用户取消拾取
        return;
      }
      const result = (await port.request({
        op: 'capture',
        tabId,
        mode: 'region',
        rect: picked.rect,
        ...(picked.viewport ? { viewport: picked.viewport } : {}),
      })) as CaptureResult | null;
      const image = result?.image;
      if (image && typeof image.data === 'string' && typeof image.mimeType === 'string') {
        setPendingImage({ data: image.data, mimeType: image.mimeType });
        // info 元素/区域产物标注拾取中心点
        setPendingPoint({ x: picked.rect.width / 2, y: picked.rect.height / 2 });
      }
    } catch (captureError) {
      setError(captureError instanceof Error ? captureError.message : String(captureError));
    } finally {
      setCapturing(false);
    }
  }, []);

  /** 把原图解码为 RGBA 帧 */
  const decodeCaptured = useCallback(
    async (image: CapturedImage): Promise<{ data: Uint8ClampedArray; width: number; height: number } | null> => {
      const img = new Image();
      await new Promise<void>((resolve, reject) => {
        img.onload = () => resolve();
        img.onerror = () => reject(new Error('截图解码失败'));
        img.src = `data:${image.mimeType};base64,${image.data}`;
      });
      const canvas = document.createElement('canvas');
      canvas.width = img.width;
      canvas.height = img.height;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        return null;
      }
      ctx.drawImage(img, 0, 0);
      return { data: ctx.getImageData(0, 0, img.width, img.height).data, width: img.width, height: img.height };
    },
    [],
  );

  /** 停止录制并导出 GIF（优先离屏编码，失败回落本地编码） */
  const stopGif = useCallback(async (): Promise<void> => {
    gifRecordingRef.current = false;
    setGifRecording(false);
    if (gifTimerRef.current !== null) {
      clearTimeout(gifTimerRef.current);
      gifTimerRef.current = null;
    }
    const frames = gifFramesRef.current;
    gifFramesRef.current = [];
    setGifFrameCount(0);
    if (frames.length === 0) {
      return;
    }
    try {
      const withDelay = frames.map((frame) => ({ ...frame, delayMs: 400 }));
      const offscreen = await encodeGifOffscreen(withDelay);
      const bytes = offscreen && offscreen.length > 0 ? offscreen : encodeGif(withDelay);
      if (bytes.length === 0) {
        return;
      }
      const blob = new Blob([new Uint8Array(bytes)], { type: 'image/gif' });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = `yuna-recording-${Date.now()}.gif`;
      anchor.click();
      URL.revokeObjectURL(url);
    } catch (gifError) {
      setError(gifError instanceof Error ? gifError.message : String(gifError));
    }
  }, []);

  /** 开始录制 GIF（定频截图） */
  const startGif = useCallback(async () => {
    const port = portRef.current;
    if (!port) {
      setError('后台服务未连接');
      return;
    }
    const windowId = await port.currentWindowId();
    const tab = (await port.request({ op: 'activeTab', windowId })) as ActiveTabInfo | null;
    const tabId = tab && typeof tab.tabId === 'number' ? tab.tabId : null;
    if (tabId === null) {
      setError('当前窗口没有活动标签');
      return;
    }
    gifFramesRef.current = [];
    setGifFrameCount(0);
    gifRecordingRef.current = true;
    setGifRecording(true);
    setError('');
    const tick = async (): Promise<void> => {
      if (!gifRecordingRef.current) {
        return;
      }
      try {
        const result = (await port.request({ op: 'capture', tabId, mode: 'viewport' })) as CaptureResult | null;
        const image = result?.image;
        if (image && typeof image.data === 'string' && typeof image.mimeType === 'string') {
          const frame = await decodeCaptured({ data: image.data, mimeType: image.mimeType });
          if (frame) {
            gifFramesRef.current.push(frame);
            setGifFrameCount(gifFramesRef.current.length);
          }
        }
      } catch {
        // info 单帧失败忽略
      }
      if (gifRecordingRef.current && gifFramesRef.current.length < 60) {
        gifTimerRef.current = window.setTimeout(tick, 400);
      } else if (gifFramesRef.current.length >= 60) {
        void stopGif();
      }
    };
    void tick();
  }, [decodeCaptured, stopGif]);

  /** 读取上传图片文件为附件 */
  const uploadFiles = useCallback((files: FileList | File[] | null) => {
    if (!files || files.length === 0) {
      return;
    }
    Array.from(files).forEach((file) => {
      if (!file.type.startsWith('image/')) {
        return;
      }
      const reader = new FileReader();
      reader.onload = () => {
        const result = typeof reader.result === 'string' ? reader.result : '';
        const comma = result.indexOf(',');
        const data = comma >= 0 ? result.slice(comma + 1) : result;
        if (data) {
          setPendingUploads((prev) => [...prev, { data, mimeType: file.type }]);
        }
      };
      reader.readAsDataURL(file);
    });
  }, []);

  /** 移除一张上传图片 */
  const removeUpload = useCallback((index: number) => {
    setPendingUploads((prev) => prev.filter((_, at) => at !== index));
  }, []);

  /** 添加当前标签为上下文 */
  const addTab = useCallback(async () => {
    const port = portRef.current;
    if (!port) {
      setError('后台服务未连接');
      return;
    }
    try {
      const windowId = await port.currentWindowId();
      const tab = (await port.request({ op: 'activeTab', windowId })) as ActiveTabInfo | null;
      if (!tab || typeof tab.tabId !== 'number') {
        setError('当前窗口没有活动标签');
        return;
      }
      const chip: TabChip = { target: `yuna-tab-${tab.tabId}`, url: tab.url, title: tab.title, viewport: null };
      setChips((prev) => [...prev, chip]);
      setError('');
    } catch (tabError) {
      setError(tabError instanceof Error ? tabError.message : String(tabError));
    }
  }, []);

  /** 移除一个标签 chip */
  const removeChip = useCallback((target: string) => {
    setChips((prev) => prev.filter((chip) => chip.target !== target));
  }, []);

  /** 新建会话（按设置附着或开新线程） */
  const newConversation = useCallback(() => {
    setEvents([]);
    setPendingImage(null);
    setPendingPoint(null);
    setError('');
    setWorking(false);
    setShowHistory(false);
    setActivePastId('');
    const port = portRef.current;
    if (settings.value.newChat === 'attach' && sessionKeyRef.current) {
      // info 附着模式：保留当前会话上下文，仅清空视图
      return;
    }
    sessionKeyRef.current = '';
    if (port) {
      port.request({ op: 'open', title: '浏览器对话', cwd: settings.value.defaultCwd }).catch((openError: unknown) => {
        setError(openError instanceof Error ? openError.message : String(openError));
      });
    }
  }, [settings.value.newChat, settings.value.defaultCwd]);

  /** 展开/收起历史会话（展开时拉取） */
  const toggleHistory = useCallback(() => {
    setShowHistory((prev) => {
      const next = !prev;
      if (next) {
        const port = portRef.current;
        if (port) {
          setHistoryLoading(true);
          port.request({ op: 'pastSessions', cwds: [] }).catch(() => setHistoryLoading(false));
        }
      }
      return next;
    });
  }, []);

  /** 刷新历史会话 */
  const refreshHistory = useCallback(() => {
    const port = portRef.current;
    if (!port) {
      return;
    }
    setHistoryLoading(true);
    port.request({ op: 'pastSessions', cwds: [] }).catch(() => setHistoryLoading(false));
  }, []);

  /** 刷新模型目录 */
  const refreshModels = useCallback(() => {
    const port = portRef.current;
    if (!port) {
      return;
    }
    void port
      .request({ op: 'models' })
      .then((result) => {
        if (Array.isArray(result)) {
          setModels(result as PanelModel[]);
        }
      })
      .catch(() => undefined);
  }, []);

  /** 重载扩展 */
  const reloadExtension = useCallback(() => {
    const port = portRef.current;
    if (port) {
      void port.request({ op: 'reload' }).catch(() => undefined);
    }
  }, []);

  /** 恢复一个历史会话 */
  const resumeSession = useCallback((id: string) => {
    sessionKeyRef.current = '';
    // info 恢复历史会话时以分隔标记重建转录
    setEvents([{ id: createId(), kind: 'marker', label: '已恢复历史会话' }]);
    setPendingImage(null);
    setPendingPoint(null);
    setPendingUploads([]);
    setError('');
    setWorking(false);
    setShowHistory(false);
    setActivePastId(id);
    const port = portRef.current;
    if (port) {
      port.request({ op: 'open', title: '浏览器对话', resume: id, cwd: settings.value.defaultCwd }).catch((openError: unknown) => {
        setError(openError instanceof Error ? openError.message : String(openError));
      });
    }
  }, [settings.value.defaultCwd]);

  /** 打开或关闭设置 */
  const toggleSettings = useCallback(() => {
    setShowSettings((prev) => !prev);
  }, []);

  /** 保存快捷指令并写回存储 */
  const saveShortcut = useCallback(
    (shortcut: Shortcut) => {
      shortcuts.set((prev) => {
        const found = prev.some((item) => item.id === shortcut.id);
        return found ? prev.map((item) => (item.id === shortcut.id ? shortcut : item)) : [...prev, shortcut];
      });
      setShortcutDraft(null);
    },
    [shortcuts],
  );

  /** 删除快捷指令 */
  const deleteShortcut = useCallback(
    (shortcut: Shortcut) => {
      shortcuts.set((prev) => prev.filter((item) => item.id !== shortcut.id));
      setShortcutDraft(null);
    },
    [shortcuts],
  );

  /** 立即运行一个快捷指令：填入编辑框并发送 */
  const runShortcut = useCallback(
    (shortcut: Shortcut) => {
      editorRef.current?.setText(shortcut.prompt);
      shortcuts.set((prev) => prev.map((item) => (item.id === shortcut.id ? { ...item, uses: item.uses + 1 } : item)));
      setShowSettings(false);
      window.setTimeout(() => {
        void send();
      }, 0);
    },
    [shortcuts, send],
  );

  /** 开始教学录制 */
  const startTeach = useCallback(async () => {
    const port = portRef.current;
    if (!port) {
      setError('后台服务未连接');
      return;
    }
    setTeachBusy(true);
    setError('');
    try {
      const windowId = await port.currentWindowId();
      const tab = (await port.request({ op: 'activeTab', windowId })) as ActiveTabInfo | null;
      if (!tab || typeof tab.tabId !== 'number') {
        setError('当前窗口没有活动标签');
        return;
      }
      await port.request({ op: 'teachStart', tabId: tab.tabId });
      recordingRef.current = true;
      setRecording(true);
      setTeachSteps([]);
      setTutorial('');
    } catch (teachError) {
      setError(teachError instanceof Error ? teachError.message : String(teachError));
    } finally {
      setTeachBusy(false);
    }
  }, []);

  /** 停止录制并生成教程 */
  const stopTeach = useCallback(async () => {
    const port = portRef.current;
    if (!port) {
      return;
    }
    setTeachBusy(true);
    try {
      const result = await port.request({ op: 'teachStop' });
      recordingRef.current = false;
      setRecording(false);
      const steps = Array.isArray(result) ? (result as TeachStep[]) : [];
      setTeachSteps(steps);
      setTutorial(steps.length > 0 ? generateTutorial(steps, { title: '浏览器操作教程' }) : '');
    } catch (teachError) {
      setError(teachError instanceof Error ? teachError.message : String(teachError));
    } finally {
      setTeachBusy(false);
    }
  }, []);

  /** 移除一个录制步骤 */
  const removeStep = useCallback((index: number) => {
    setTeachSteps((prev) => prev.filter((_, at) => at !== index));
  }, []);

  /** 处理客户端斜杠命令；未知命令返回 false 以便透传后端 */
  const runCommand = useCallback(
    (raw: string): boolean => {
      const matched = /^\/([A-Za-z0-9_-]+)/.exec(raw.trim());
      if (!matched) {
        return false;
      }
      switch (matched[1].toLowerCase()) {
        case 'help':
          setEvents((prev) => [
            ...prev,
            { id: createId(), kind: 'reply', text: '可用命令：/help /new /clear /capture /teach /model /tabs /schedule（/compact 等透传后端）', streaming: false },
          ]);
          return true;
        case 'new':
          newConversation();
          return true;
        case 'clear':
          setEvents([]);
          return true;
        case 'capture':
          void capture();
          return true;
        case 'teach':
          void startTeach();
          return true;
        case 'tabs':
          void addTab();
          return true;
        case 'schedule':
          setShortcutDraft({ existing: null, name: '', prompt: '', startUrl: '', scheduled: true });
          return true;
        case 'model':
          setEvents((prev) => [
            ...prev,
            {
              id: createId(),
              kind: 'reply',
              text: models.length > 0 ? '可用模型：' + models.map((item) => item.key).join('、') : '尚未获取模型目录',
              streaming: false,
            },
          ]);
          return true;
        default:
          return false;
      }
    },
    [newConversation, capture, addTab, models, startTeach],
  );

  /** 提交输入（客户端命令优先） */
  const submitComposer = useCallback(() => {
    const content = editorRef.current?.read((id) => shortcuts.value.find((item) => item.id === id)?.prompt);
    const display = content?.display ?? '';
    if (!display.trim()) {
      return;
    }
    if (display.trim().startsWith('/') && runCommand(display)) {
      editorRef.current?.clear();
      return;
    }
    if (working) {
      enqueue();
    } else {
      void send();
    }
  }, [runCommand, working, enqueue, send, shortcuts.value]);

  /** 停止当前回合 */
  const cancel = useCallback(() => {
    const port = portRef.current;
    const sessionKey = sessionKeyRef.current;
    if (port && sessionKey) {
      port.request({ op: 'cancel', sessionKey }).catch(() => undefined);
    }
  }, []);

  /** 转录项 */
  const timeline = useMemo(() => buildTimeline(events), [events]);

  /** 斜杠菜单候选 */
  const slashEntries = useMemo<MenuEntry[]>(() => {
    if (slashQuery === null) {
      return [];
    }
    const query = slashQuery.toLowerCase();
    const matches = (...words: string[]): boolean => query === '' || words.some((word) => word.toLowerCase().includes(query));
    const entries: MenuEntry[] = [];
    const run = (action: () => void) => () => {
      editorRef.current?.resolveSlash(null);
      action();
    };
    if (matches('new', 'chat')) {
      entries.push({ kind: 'item', id: 'cmd-new', label: '新对话', meta: '/new', icon: <SquarePen size={16} />, onSelect: run(newConversation) });
    }
    if (matches('clear')) {
      entries.push({ kind: 'item', id: 'cmd-clear', label: '清空转录', meta: '/clear', icon: <Zap size={16} />, onSelect: run(() => setEvents([])) });
    }
    if (matches('schedule')) {
      entries.push({
        kind: 'item',
        id: 'cmd-schedule',
        label: '定时…',
        meta: '/schedule',
        icon: <CalendarClock size={16} />,
        onSelect: run(() => setShortcutDraft({ existing: null, name: '', prompt: '', startUrl: '', scheduled: true })),
      });
    }
    if (entries.length > 0 && sortShortcuts(shortcuts.value).length > 0) {
      entries.push({ kind: 'separator', id: 'sep-shortcuts' });
    }
    for (const shortcut of sortShortcuts(shortcuts.value).filter((item) => matches(item.name))) {
      entries.push({
        kind: 'item',
        id: `shortcut-${shortcut.id}`,
        label: `/${shortcut.name}`,
        description: shortcut.prompt.replace(/\s+/g, ' ').slice(0, 80),
        meta: shortcut.schedule === undefined ? undefined : scheduleCaption(shortcut.schedule),
        icon: <Zap size={16} />,
        trailing: {
          label: `编辑 /${shortcut.name}`,
          icon: <SquarePen size={13} />,
          onClick: () => {
            editorRef.current?.resolveSlash(null);
            setShortcutDraft({ existing: shortcut, name: shortcut.name, prompt: shortcut.prompt, startUrl: shortcut.startUrl ?? '', scheduled: shortcut.schedule !== undefined });
          },
        },
        onSelect: () => editorRef.current?.resolveSlash({ id: shortcut.id, name: shortcut.name }),
      });
    }
    return entries;
  }, [slashQuery, shortcuts.value, newConversation]);

  /** 斜杠菜单是否展开 */
  const slashOpen = slashQuery !== null && !slashDismissed && slashEntries.length > 0;

  /** 编辑器按键先行处理斜杠菜单 */
  const onEditorKey = useCallback(
    (event: ReactKeyboardEvent<HTMLDivElement>): boolean => {
      if (!slashOpen) {
        return false;
      }
      return slashMenuRef.current?.handleKey(event) ?? false;
    },
    [slashOpen],
  );

  /** 空态建议词 */
  const suggestionPrompts = useMemo(() => {
    const custom = activeHost !== '' ? suggestions.value[activeHost] : undefined;
    return (custom && custom.length > 0 ? custom : DEFAULT_SUGGESTIONS).slice(0, 3);
  }, [activeHost, suggestions.value]);

  /** 快捷指令被占用的名称 */
  const takenNames = useMemo(
    () => shortcuts.value.filter((item) => item.id !== shortcutDraft?.existing?.id).map((item) => item.name),
    [shortcuts.value, shortcutDraft],
  );

  return (
    <main className="relay-panel">
      <header className="relay-header">
        <div className="relay-header-main">
          <h1 className="relay-title">Yuna 侧栏</h1>
          <p className="relay-subtitle">{workspace ? `工作区：${workspace}` : '浏览器当前页面随手记'}</p>
        </div>
        <div className="relay-header-right">
          <button type="button" className="relay-button" onClick={toggleHistory}>
            <History size={13} /> 历史会话
          </button>
          <button type="button" className="relay-button" onClick={newConversation}>
            <Plus size={13} /> 新对话
          </button>
          <button type="button" className="relay-button" onClick={() => setShortcutDraft({ existing: null, name: '', prompt: '', startUrl: '', scheduled: false })}>
            <Zap size={13} /> 快捷指令
          </button>
          <button type="button" className="relay-button" onClick={toggleSettings}>
            <Settings size={13} /> 设置
          </button>
          <span className={connected ? 'relay-dot is-on' : 'relay-dot'} aria-hidden="true" />
        </div>
      </header>

      {error ? <p className="relay-status relay-status-error">{error}</p> : null}

      {showHistory ? (
        <SessionList
          sessions={pastSessions}
          activeId={activePastId}
          loading={historyLoading}
          onSelect={resumeSession}
          onNew={newConversation}
          onRefresh={refreshHistory}
          onClose={() => setShowHistory(false)}
        />
      ) : null}

      <section className="relay-card relay-transcript-card" aria-label="对话记录">
        <Transcript items={timeline} />
        {slashOpen ? (
          <div className="relay-slash">
            <Menu
              entries={slashEntries}
              handle={slashMenuRef}
              className="relay-slash-menu"
              empty="无匹配指令"
              onClose={() => setSlashDismissed(true)}
            />
          </div>
        ) : null}
      </section>

      <section className="relay-card">
        {events.length === 0 && suggestionPrompts.length > 0 ? (
          <div className="relay-suggestions">
            {suggestionPrompts.map((prompt) => (
              <button key={prompt} type="button" className="relay-suggestion" onClick={() => editorRef.current?.setText(prompt)}>
                {prompt}
              </button>
            ))}
          </div>
        ) : null}
        {chips.length > 0 ? (
          <div className="relay-chips">
            {chips.map((chip) => (
              <span key={chip.target} className="relay-chip">
                {chip.title || chip.url || chip.target}
                <button
                  type="button"
                  className="relay-chip-remove"
                  aria-label={`移除标签 ${chip.target}`}
                  onClick={() => removeChip(chip.target)}
                >
                  ×
                </button>
              </span>
            ))}
          </div>
        ) : null}
        {pendingImage ? (
          <div className="relay-capture-chip">
            <Thumb
              imgAlt="待发送截图"
              image={{
                src: `data:${pendingImage.mimeType};base64,${pendingImage.data}`,
                alt: '待发送截图',
                ...(pendingPoint ? { point: pendingPoint } : {}),
              }}
              onOpen={() => {
                if (pendingImage) {
                  setPreview({
                    src: `data:${pendingImage.mimeType};base64,${pendingImage.data}`,
                    alt: '图片预览',
                    ...(pendingPoint ? { point: pendingPoint } : {}),
                  });
                }
              }}
            />
            <button type="button" className="relay-button" onClick={() => { setPendingImage(null); setPendingPoint(null); }}>
              移除截图
            </button>
          </div>
        ) : null}
        {pendingUploads.length > 0 ? (
          <div className="relay-capture-chip">
            {pendingUploads.map((upload, index) => (
              <span key={`upload-${index}`} className="relay-upload-item">
                <Thumb
                  imgAlt={`待发送图片 ${index + 1}`}
                  image={{
                    src: `data:${upload.mimeType};base64,${upload.data}`,
                    alt: `待发送图片 ${index + 1}`,
                  }}
                  onOpen={() => setPreview({ src: `data:${upload.mimeType};base64,${upload.data}`, alt: '图片预览' })}
                />
                <button
                  type="button"
                  className="relay-chip-remove"
                  aria-label={`移除图片 ${index + 1}`}
                  onClick={() => removeUpload(index)}
                >
                  ×
                </button>
              </span>
            ))}
          </div>
        ) : null}
        <Editor
          handle={editorRef}
          disabled={false}
          onEmptyChange={setComposerEmpty}
          onSlash={(query) => {
            setSlashQuery(query);
            if (query === null) {
              setSlashDismissed(false);
            }
          }}
          onKey={onEditorKey}
          onSubmit={() => submitComposer()}
          onRecall={() => undefined}
          onPasteFiles={uploadFiles}
        />
        <div className="relay-actions">
          <input
            className="relay-input"
            type="search"
            aria-label="搜索模型"
            placeholder="搜索模型"
            value={modelQuery}
            onChange={(event) => setModelQuery(event.target.value)}
            disabled={working}
          />
          <select
            className="relay-select"
            aria-label="选择模型"
            value={modelKey}
            onChange={(event) => setModelKey(event.target.value)}
            disabled={working}
          >
            <option value="">默认模型</option>
            {groupModels(filterModels(models, modelQuery)).map((group) => (
              <optgroup key={group.provider} label={group.provider}>
                {group.models.map((model) => (
                  <option key={model.key} value={model.key}>
                    {model.name}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
          <input
            ref={fileInputRef}
            className="relay-file-input"
            type="file"
            accept="image/*"
            multiple
            aria-label="上传图片文件"
            onChange={(event) => {
              uploadFiles(event.target.files);
              event.target.value = '';
            }}
          />
          <button type="button" className="relay-button" onClick={() => fileInputRef.current?.click()} disabled={working}>
            上传图片
          </button>
          <button type="button" className="relay-button" onClick={() => void addTab()} disabled={working}>
            添加当前标签
          </button>
          <button type="button" className="relay-button" onClick={() => void capture()} disabled={capturing || working}>
            {capturing ? '截图中…' : '截图'}
          </button>
          <button type="button" className="relay-button" onClick={() => void regionCapture('region')} disabled={capturing || working}>
            框选截图
          </button>
          <button type="button" className="relay-button" onClick={() => void regionCapture('element')} disabled={capturing || working}>
            元素截图
          </button>
          {gifRecording ? (
            <button type="button" className="relay-button" onClick={() => void stopGif()}>
              停止GIF({gifFrameCount})
            </button>
          ) : (
            <button type="button" className="relay-button" onClick={() => void startGif()} disabled={working || capturing}>
              录制GIF
            </button>
          )}
          {working ? (
            <>
              <button type="button" className="relay-button" onClick={enqueue} disabled={composerEmpty}>
                {queue.length > 0 ? `排队(${queue.length})` : '排队'}
              </button>
              <button type="button" className="relay-button" onClick={cancel}>
                停止
              </button>
            </>
          ) : (
            <button type="button" className="relay-button relay-button-primary" onClick={submitComposer}>
              发送
            </button>
          )}
        </div>
      </section>

      <section className="relay-card" aria-label="教学录制">
        <div className="relay-session-head">
          <h2 className="relay-card-title">教学录制</h2>
          <span className="relay-status">
            {recording ? '录制中' : teachSteps.length > 0 ? `已录制 ${teachSteps.length} 步` : '未开始'}
          </span>
        </div>
        <div className="relay-actions">
          <button type="button" className="relay-button" onClick={() => void startTeach()} disabled={recording || teachBusy}>
            {teachBusy && !recording ? '启动中…' : '开始录制'}
          </button>
          <button type="button" className="relay-button" onClick={() => void stopTeach()} disabled={!recording || teachBusy}>
            {teachBusy && recording ? '生成中…' : '停止并生成'}
          </button>
        </div>
        {teachSteps.length > 0 ? (
          <ol className="relay-teach-steps">
            {teachSteps.map((step, index) => (
              <li key={`${step.kind || 'step'}-${index}`}>
                {describeTeachStep(step)}
                <button
                  type="button"
                  className="relay-chip-remove"
                  aria-label={`移除步骤 ${index + 1}`}
                  onClick={() => removeStep(index)}
                >
                  ×
                </button>
              </li>
            ))}
          </ol>
        ) : null}
        {tutorial ? <pre className="relay-tutorial">{tutorial}</pre> : null}
      </section>

      {showSettings ? (
        <SettingsSheet
          settings={settings}
          suggestions={suggestions}
          shortcuts={shortcuts.value}
          connected={connected}
          workspace={workspace}
          modelCount={models.length}
          activeHost={activeHost}
          onReload={reloadExtension}
          onRefreshModels={refreshModels}
          onEditShortcut={(shortcut) =>
            setShortcutDraft(
              shortcut === null
                ? { existing: null, name: '', prompt: '', startUrl: '', scheduled: false }
                : {
                    existing: shortcut,
                    name: shortcut.name,
                    prompt: shortcut.prompt,
                    startUrl: shortcut.startUrl ?? '',
                    scheduled: shortcut.schedule !== undefined,
                  },
            )
          }
          onRunShortcut={runShortcut}
          onClose={() => setShowSettings(false)}
        />
      ) : null}

      {shortcutDraft ? (
        <ShortcutSheet
          draft={shortcutDraft}
          taken={takenNames}
          models={models.map((model) => ({ key: model.key, name: model.name }))}
          defaultCwd={settings.value.defaultCwd}
          onSave={saveShortcut}
          onDelete={deleteShortcut}
          onClose={() => setShortcutDraft(null)}
        />
      ) : null}

      {preview ? <Lightbox image={preview} onClose={() => setPreview(null)} /> : null}
    </main>
  );
}

/** 把旧的持久化消息镜像转换为事件流 */
function messagesToEvents(messages: Array<Record<string, unknown>>): TimelineEvent[] {
  const events: TimelineEvent[] = [];
  for (const message of messages) {
    const id = typeof message.id === 'string' ? message.id : createId();
    const role = message.role;
    const text = typeof message.text === 'string' ? message.text : '';
    if (role === 'user') {
      events.push({ id, kind: 'user', text });
    } else if (role === 'assistant') {
      const thinking = typeof message.thinkingText === 'string' ? message.thinkingText : '';
      if (thinking !== '') {
        events.push({ id: `${id}-th`, kind: 'thinking', text: thinking });
      }
      if (text !== '') {
        events.push({ id: `${id}-r`, kind: 'reply', text, streaming: false });
      }
    }
  }
  return events;
}

/** 从事件流派生持久化消息镜像（向后兼容旧读取方） */
function eventsToMessages(events: readonly TimelineEvent[]): Array<Record<string, unknown>> {
  const messages: Array<Record<string, unknown>> = [];
  for (const event of events) {
    if (event.kind === 'user') {
      messages.push({ id: event.id, role: 'user', text: event.text });
    } else if (event.kind === 'reply') {
      messages.push({ id: event.id, role: 'assistant', text: event.text, status: 'done' });
    } else if (event.kind === 'thinking') {
      messages.push({ id: event.id, role: 'assistant', text: '', thinkingText: event.text });
    }
  }
  return messages;
}
