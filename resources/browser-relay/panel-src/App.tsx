// info 侧栏 React 版根组件：连接 worker 端口、维护时间线与会话，使用共享聊天 UI 渲染消息与输入
import {
  Camera,
  Crop,
  Film,
  Focus,
  GraduationCap,
  History,
  Link,
  ListPlus,
  MoreHorizontal,
  Plus,
  Settings,
  Square,
  Zap,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import hljs from 'highlight.js/lib/common';
import type {
  ChatTurnAction,
  ChatTurnActionId,
  ChatUiAttachment,
  ChatUiCodeFenceRenderArgs,
  ChatUiMarkdownRenderers,
  ChatUiMessage,
  ChatUiMessageRef,
  ChatUiModel,
  ChatUiSlashCommand,
  ChatUiT,
} from '../../../src/shared/chat-ui/types';
import { MessageList } from '../../../src/shared/chat-ui/MessageList';
import { Composer } from '../../../src/shared/chat-ui/Composer';
import type {
  ActiveTabInfo,
  CaptureResult,
  CapturedImage,
  PanelDownload,
  PanelFrame,
  PanelModel,
  PanelPastSession,
  PanelTheme,
  Shortcut,
} from './types';
import { WorkerPort, loadPanelStore, savePanelStore } from './port';
import { composePrompt, tabContextTag, type TabChip } from './composer';
import { describeStep as describeTeachStep, generateTutorial, type TeachStep } from './tutorial';
import { encodeGif, encodeGifOffscreen } from './gifExport';
import { IconButton, useEscape, useEscapeListener, useOutsidePress } from './ui';
import { ShortcutSheet, type ShortcutDraft } from './shortcut';
import { SettingsSheet } from './settings';
import { SessionList } from './sessions';
import { Lightbox, type LightboxImage } from './media';
import type { TimelineEvent } from './timeline';
import { buildChatMessages, messageText } from './chatMessages';
import type { Point } from './describe';
import {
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

/** 共享聊天 UI 的文案注入：直接使用缺省中文文案 */
const t: ChatUiT = (_key, fallback) => fallback;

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

/** 从消息列表向前查找最近一条用户消息文本 */
function findPrecedingUserText(messages: readonly ChatUiMessage[], from: number): string | null {
  for (let index = from; index >= 0; index -= 1) {
    const message = messages[index];
    if (message !== undefined && message.kind === 'user') {
      return message.content;
    }
  }
  return null;
}

/** 把文本写入系统剪贴板（不可用时静默忽略） */
async function copyToClipboard(text: string): Promise<void> {
  if (text === '') {
    return;
  }
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    // info 剪贴板不可用时静默忽略
  }
}

/** 侧栏对话根组件 */
/** 高亮代码围栏：语法高亮 + 复制按钮 */
function HighlightedCodeFence({ language, code }: ChatUiCodeFenceRenderArgs): ReactNode {
	const codeRef = useRef<HTMLElement | null>(null);
	useEffect(() => {
		const element = codeRef.current;
		if (!element) {
			return;
		}
		try {
			const highlighted =
				language && hljs.getLanguage(language)
					? hljs.highlight(code, { language }).value
					: hljs.highlightAuto(code).value;
			element.innerHTML = highlighted;
		} catch {
			element.textContent = code;
		}
	}, [code, language]);
	return (
		<div className="ref-code-block">
			<button
				type="button"
				className="ref-code-copy"
				title="复制代码"
				aria-label="复制代码"
				onClick={() => {
					if (typeof navigator !== 'undefined' && navigator.clipboard) {
						void navigator.clipboard.writeText(code);
					}
				}}
			>
				复制
			</button>
			<pre>
				<code ref={codeRef} className={language ? `language-${language}` : undefined} />
			</pre>
		</div>
	);
}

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
  /** 下载跟踪列表（扩展广播，最近在前） */
  const [downloads, setDownloads] = useState<PanelDownload[]>([]);
  /** 选中的模型键 */
  const [modelKey, setModelKey] = useState('');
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
  /** 是否展开「更多」菜单（页面操作收口） */
  const [moreOpen, setMoreOpen] = useState(false);
  /** 快捷指令编辑草稿（null 表示关闭） */
  const [shortcutDraft, setShortcutDraft] = useState<ShortcutDraft | null>(null);
  /** 错误提示 */
  const [error, setError] = useState('');
  /** 输入框受控文本 */
  const [inputValue, setInputValue] = useState('');
  /** 当前活动站点主机名 */
  const [activeHost, setActiveHost] = useState('');
  /** 是否正在录制 GIF */
  const [gifRecording, setGifRecording] = useState(false);
  /** 已录制 GIF 帧数 */
  const [gifFrameCount, setGifFrameCount] = useState(0);
  /** 最近一次 IDE 帧主题（用于明暗与强调色注入） */
  const [frameTheme, setFrameTheme] = useState<PanelTheme | null>(null);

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
  /** 聊天根节点（用于注入 IDE 主题覆盖变量） */
  const rootRef = useRef<HTMLElement | null>(null);
  /** 「更多」菜单外层（用于点击外部关闭） */
  const moreWrapRef = useRef<HTMLDivElement | null>(null);
  /** 工具渲染细节缓存（toolCallId → details，供卡片补挂） */
  const toolDetailRef = useRef<Map<string, unknown>>(new Map());
  /** 工具流式入参缓存（toolCallId → 已拼接的 JSON 片段） */
  const toolInputStreamRef = useRef<Map<string, string>>(new Map());

  /** 全局 Esc 监听 */
  useEscapeListener();
  /** Esc / 点击外部关闭「更多」菜单 */
  useEscape(moreOpen, () => setMoreOpen(false));
  useOutsidePress(moreWrapRef, moreOpen, () => setMoreOpen(false));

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
          const detail = toolDetailRef.current.get(stepId);
          const inputStream = toolInputStreamRef.current.get(stepId);
          return [
            ...prev,
            {
              id: stepId,
              kind: 'step',
              name: frame.name,
              args: frame.args,
              intent: frame.intent,
              status: 'running',
              ...(detail !== undefined ? { detail } : {}),
              ...(inputStream !== undefined ? { inputStream } : {}),
            },
          ];
        }
        const detail = frame.id ? toolDetailRef.current.get(frame.id) : undefined;
        const list = prev.slice();
        for (let index = list.length - 1; index >= 0; index -= 1) {
          const item = list[index];
          if (item.kind === 'step' && item.status === 'running' && (frame.id === undefined || item.id === frame.id)) {
            list[index] = {
              ...item,
              status:
                frame.status === 'result'
                  ? frame.success === false || frame.error
                    ? 'error'
                    : 'done'
                  : 'running',
              ...(frame.error ? { error: frame.error } : {}),
              ...(frame.result !== undefined ? { result: frame.result } : {}),
              ...(frame.success !== undefined ? { success: frame.success } : {}),
              ...(detail !== undefined ? { detail } : {}),
            };
            break;
          }
        }
        return list;
      });
    },
    [nextId],
  );

  /** 挂接工具渲染细节（tool_render_details）到对应步骤 */
  const applyToolDetail = useCallback((frame: Extract<PanelFrame, { op: 'toolDetail' }>) => {
    toolDetailRef.current.set(frame.id, frame.details);
    setEvents((prev) => {
      let changed = false;
      const list = prev.map((item) => {
        if (item.kind === 'step' && item.id === frame.id) {
          changed = true;
          return { ...item, detail: frame.details };
        }
        return item;
      });
      return changed ? list : prev;
    });
  }, []);

  /** 追加流式工具入参到对应步骤 */
  const applyToolInput = useCallback((frame: Extract<PanelFrame, { op: 'toolInput' }>) => {
    const previous = toolInputStreamRef.current.get(frame.id) ?? '';
    const next = `${previous}${frame.partialJson}`.slice(-4000);
    toolInputStreamRef.current.set(frame.id, next);
    setEvents((prev) => {
      let changed = false;
      const list = prev.map((item) => {
        if (item.kind === 'step' && item.id === frame.id) {
          changed = true;
          return { ...item, inputStream: next };
        }
        return item;
      });
      return changed ? list : prev;
    });
  }, []);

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

  /** 记录 IDE 帧主题（明暗与强调色由派生状态注入） */
  const applyFrameTheme = useCallback((theme: PanelTheme | undefined) => {
    if (!theme) {
      return;
    }
    lastThemeRef.current = theme;
    setFrameTheme(theme);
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
        case 'toolDetail':
          applyToolDetail(frame);
          return;
        case 'toolInput':
          applyToolInput(frame);
          return;
        case 'download': {
          const item = frame.download;
          setDownloads((prev) => [item, ...prev.filter((entry) => entry.id !== item.id)].slice(0, 8));
          return;
        }
        case 'done': {
          const aborted = frame.status === 'aborted';
          finishTurn(aborted ? 'aborted' : 'completed');
          // info 中止时取回未发送队列到输入框
          if (aborted && queueRef.current.length > 0) {
            const pending = queueRef.current;
            setQueue([]);
            const recalled = pending.map((item) => item.displayText).join('\n');
            setInputValue((prev) => (prev.trim() === '' ? recalled : `${recalled}\n${prev}`));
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
    [appendDelta, appendTool, applyToolDetail, applyToolInput, finishTurn, failTurn, applyFrameTheme],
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

  /** 连接建立后补拉一次模型目录（挂载首拉可能早于连接就绪） */
  useEffect(() => {
    if (!connected) {
      return;
    }
    let cancelled = false;
    portRef.current
      ?.request({ op: 'models' })
      .then((result) => {
        if (!cancelled && Array.isArray(result) && result.length > 0) {
          setModels(result as PanelModel[]);
        }
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [connected]);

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

  /** 派生明暗方案：用户显式选择优先，否则跟随 IDE 帧主题，最终回落到暗色 */
  const scheme: 'light' | 'dark' = useMemo(() => {
    const preferred = settings.value.theme;
    if (preferred === 'light' || preferred === 'dark') {
      return preferred;
    }
    return frameTheme?.mode === 'light' ? 'light' : 'dark';
  }, [settings.value.theme, frameTheme]);

  /** 把明暗方案同步到文档根节点，供面板外层样式与浮层使用 */
  useEffect(() => {
    document.documentElement.setAttribute('data-theme', scheme);
  }, [scheme]);

  /** 把 IDE 帧主题的强调色/背景/前景注入聊天根节点，覆盖共享令牌 */
  useEffect(() => {
    const element = rootRef.current;
    if (element === null) {
      return;
    }
    const apply = (name: string, value: string | undefined): void => {
      if (typeof value === 'string' && value !== '') {
        element.style.setProperty(name, value);
      } else {
        element.style.removeProperty(name);
      }
    };
    apply('--void-accent', frameTheme?.accent);
    apply('--void-ring', frameTheme?.accent);
    apply('--void-bg-0', frameTheme?.background);
    apply('--void-fg-0', frameTheme?.foreground);
  }, [frameTheme]);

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

  /** 把输入中的 /快捷指令 展开为完整提示词 */
  const expandShortcuts = useCallback(
    (raw: string): string => {
      let output = raw;
      for (const item of shortcuts.value) {
        const pattern = new RegExp(`(^|\\s)/${item.name}(?=\\s|$)`, 'g');
        output = output.replace(pattern, (_match, lead: string) => `${lead}${item.prompt}`);
      }
      return output;
    },
    [shortcuts.value],
  );

  /** 由给定文本构建待发送回合快照 */
  const buildPayloadFrom = useCallback(
    (raw: string): QueuedSend | null => {
      const expanded = expandShortcuts(raw).trim();
      if (expanded === '') {
        return null;
      }
      const tags = chips.map((chip) => tabContextTag(chip)).filter((tag) => tag.length > 0);
      return {
        displayText: raw.trim(),
        sendText: composePrompt(tags, expanded),
        model: modelKey,
        images: pendingImage ? [pendingImage] : [],
        uploads: pendingUploads,
      };
    },
    [expandShortcuts, chips, modelKey, pendingImage, pendingUploads],
  );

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

  /** 清空输入附件（文本由调用方清空） */
  const clearAttachments = useCallback(() => {
    setPendingImage(null);
    setPendingPoint(null);
    setPendingUploads([]);
  }, []);

  /** 把一个快照放入排队（生成中） */
  const enqueuePayload = useCallback((payload: QueuedSend) => {
    setQueue((prev) => [...prev, payload]);
  }, []);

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

  /** 立即运行一个快捷指令：填入编辑框并关闭设置 */
  const runShortcut = useCallback(
    (shortcut: Shortcut) => {
      setInputValue(shortcut.prompt);
      shortcuts.set((prev) => prev.map((item) => (item.id === shortcut.id ? { ...item, uses: item.uses + 1 } : item)));
      setShowSettings(false);
    },
    [shortcuts],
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

  /** 提交一段文本：客户端命令优先，其次按空闲/生成中发送或排队 */
  const submitText = useCallback(
    async (raw: string) => {
      const trimmed = raw.trim();
      if (trimmed === '') {
        return;
      }
      if (trimmed.startsWith('/') && runCommand(trimmed)) {
        setInputValue('');
        return;
      }
      const payload = buildPayloadFrom(raw);
      if (!payload) {
        return;
      }
      setInputValue('');
      clearAttachments();
      if (working) {
        enqueuePayload(payload);
      } else {
        await dispatch(payload);
      }
    },
    [runCommand, buildPayloadFrom, working, enqueuePayload, dispatch, clearAttachments],
  );

  /** 输入区发送回调（供共享 Composer 保持 loading） */
  const handleComposerSend = useCallback(
    async (value: string) => {
      await submitText(value);
    },
    [submitText],
  );

  /** 生成中把当前输入放入队列 */
  const queueFromInput = useCallback(() => {
    const payload = buildPayloadFrom(inputValue);
    if (!payload) {
      return;
    }
    enqueuePayload(payload);
    setInputValue('');
    clearAttachments();
  }, [buildPayloadFrom, inputValue, enqueuePayload, clearAttachments]);

  /** 停止当前回合 */
  const handleStop = useCallback(async () => {
    const port = portRef.current;
    const sessionKey = sessionKeyRef.current;
    if (port && sessionKey) {
      await port.request({ op: 'cancel', sessionKey }).catch(() => undefined);
    }
  }, []);

  /** 共享消息列表 */
  const chatMessages = useMemo<ChatUiMessage[]>(() => buildChatMessages(events), [events]);
  /** 当前是否已有流式正文（决定是否展示等待点） */
  const replyActive = useMemo(() => events.some((event) => event.kind === 'reply' && event.streaming), [events]);
  /** 等待点显隐 */
  const pendingStreaming = working && !replyActive;

  /** 按消息计算可用轮次动作 */
  const actionsFor = useCallback(
    (message: ChatUiMessage): ChatTurnAction[] => {
      if (message.kind === 'divider') {
        return [];
      }
      const actions: ChatTurnAction[] = [];
      if (messageText(message) !== '') {
        actions.push({ id: 'copy', label: '复制' });
      }
      if (message.kind === 'user') {
        actions.push({ id: 'edit', label: '编辑重发', enabled: !working });
      } else {
        actions.push({ id: 'retry', label: '重试', enabled: !working });
      }
      return actions;
    },
    [working],
  );

  /** 执行轮次动作：复制 / 重试 / 编辑重发 */
  const onTurnAction = useCallback(
    (action: ChatTurnActionId, ref: ChatUiMessageRef) => {
      const message = chatMessages[ref.index];
      if (message === undefined) {
        return;
      }
      if (action === 'copy') {
        void copyToClipboard(messageText(message));
        return;
      }
      if (action === 'edit' && message.kind === 'user') {
        setInputValue(message.content);
        return;
      }
      if (action === 'retry') {
        const userText = findPrecedingUserText(chatMessages, ref.index);
        if (userText !== null) {
          void submitText(userText);
        }
      }
    },
    [chatMessages, submitText],
  );

  /** 输入区附件映射为共享附件模型 */
  const composerAttachments = useMemo<ChatUiAttachment[]>(() => {
    const list: ChatUiAttachment[] = [];
    if (pendingImage !== null) {
      const url = `data:${pendingImage.mimeType};base64,${pendingImage.data}`;
      list.push({ id: 'shot', name: '待发送截图', kind: 'image', thumbnailUrl: url, url });
    }
    pendingUploads.forEach((upload, index) => {
      const url = `data:${upload.mimeType};base64,${upload.data}`;
      list.push({ id: `upload-${index}`, name: `待发送图片 ${index + 1}`, kind: 'image', thumbnailUrl: url, url });
    });
    return list;
  }, [pendingImage, pendingUploads]);

  /** 点击附件打开大图预览 */
  const openAttachment = useCallback(
    (attachment: ChatUiAttachment) => {
      const src = attachment.url ?? attachment.thumbnailUrl ?? '';
      if (attachment.id === 'shot' && pendingPoint !== null) {
        setPreview({ src, alt: '图片预览', point: pendingPoint });
        return;
      }
      setPreview({ src, alt: '图片预览' });
    },
    [pendingPoint],
  );

  /** 移除附件（截图或上传图片） */
  const onRemoveAttachment = useCallback(
    (id: string) => {
      if (id === 'shot') {
        setPendingImage(null);
        setPendingPoint(null);
        return;
      }
      const index = Number(id.replace('upload-', ''));
      if (!Number.isNaN(index)) {
        removeUpload(index);
      }
    },
    [removeUpload],
  );

  /** 模型浮层候选（含默认模型） */
  const chatModels = useMemo<ChatUiModel[]>(() => {
    const list: ChatUiModel[] = [{ id: '', label: '默认模型', description: '会话默认' }];
    for (const model of models) {
      list.push({ id: model.key, label: model.name, description: model.provider });
    }
    return list;
  }, [models]);

  /** 斜杠命令提示（内置命令 + 快捷指令） */
  const slashCommands = useMemo<ChatUiSlashCommand[]>(() => {
    const base: ChatUiSlashCommand[] = [
      { name: '/new', description: '新对话' },
      { name: '/clear', description: '清空转录' },
      { name: '/capture', description: '截取当前页面' },
      { name: '/teach', description: '教学录制' },
      { name: '/tabs', description: '添加当前标签' },
      { name: '/schedule', description: '定时…' },
      { name: '/model', description: '查看模型' },
      { name: '/help', description: '帮助' },
    ];
    const extra = sortShortcuts(shortcuts.value).map((item) => ({
      name: `/${item.name}`,
      description: item.prompt.replace(/\s+/g, ' ').slice(0, 60),
    }));
    return [...base, ...extra];
  }, [shortcuts.value]);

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

  /** Markdown 渲染注册表：代码围栏走语法高亮 */
  const markdownRenderers = useMemo<ChatUiMarkdownRenderers>(
    () => ({ codeFence: (args: ChatUiCodeFenceRenderArgs) => <HighlightedCodeFence {...args} /> }),
    [],
  );

  return (
    <main className="relay-panel relay-chat-root yuna-chat-root" data-color-scheme={scheme} ref={rootRef}>
      <header className="ref-side-conversation-panel-header relay-chat-header">
        <div className="ref-side-conversation-panel-titles">
          <h1 className="relay-title">Yuna 侧栏</h1>
          <p className="relay-subtitle">{workspace ? `工作区：${workspace}` : '浏览器当前页面随手记'}</p>
        </div>
        <div className="relay-header-right">
          <IconButton label="历史会话" onClick={toggleHistory}>
            <History size={14} />
          </IconButton>
          <IconButton label="新对话" onClick={newConversation}>
            <Plus size={14} />
          </IconButton>
          <IconButton
            label="快捷指令"
            onClick={() => setShortcutDraft({ existing: null, name: '', prompt: '', startUrl: '', scheduled: false })}
          >
            <Zap size={14} />
          </IconButton>
          <IconButton label="设置" onClick={toggleSettings}>
            <Settings size={14} />
          </IconButton>
          <div className="relay-more-wrap" ref={moreWrapRef}>
            <IconButton label="更多" onClick={() => setMoreOpen((prev) => !prev)}>
              <MoreHorizontal size={14} />
            </IconButton>
            {moreOpen ? (
              <div className="relay-menu relay-more-menu" role="menu" aria-label="更多操作">
                <button
                  type="button"
                  className="relay-menu-row"
                  disabled={capturing || working}
                  onClick={() => {
                    setMoreOpen(false);
                    void capture();
                  }}
                >
                  <Camera size={14} />
                  <span>截图</span>
                </button>
                <button
                  type="button"
                  className="relay-menu-row"
                  disabled={capturing || working}
                  onClick={() => {
                    setMoreOpen(false);
                    void regionCapture('region');
                  }}
                >
                  <Crop size={14} />
                  <span>框选截图</span>
                </button>
                <button
                  type="button"
                  className="relay-menu-row"
                  disabled={capturing || working}
                  onClick={() => {
                    setMoreOpen(false);
                    void regionCapture('element');
                  }}
                >
                  <Focus size={14} />
                  <span>元素截图</span>
                </button>
                <button
                  type="button"
                  className="relay-menu-row"
                  disabled={working}
                  onClick={() => {
                    setMoreOpen(false);
                    void addTab();
                  }}
                >
                  <Link size={14} />
                  <span>添加当前标签</span>
                </button>
                <button
                  type="button"
                  className="relay-menu-row"
                  onClick={() => {
                    setMoreOpen(false);
                    fileInputRef.current?.click();
                  }}
                >
                  <Plus size={14} />
                  <span>上传图片</span>
                </button>
                {gifRecording ? (
                  <button
                    type="button"
                      className="relay-menu-row"
                    onClick={() => {
                      setMoreOpen(false);
                      void stopGif();
                    }}
                  >
                    <Square size={14} />
                    <span>停止GIF（{gifFrameCount} 帧）</span>
                  </button>
                ) : (
                  <button
                    type="button"
                      className="relay-menu-row"
                    disabled={working || capturing}
                    onClick={() => {
                      setMoreOpen(false);
                      void startGif();
                    }}
                  >
                    <Film size={14} />
                    <span>录制GIF</span>
                  </button>
                )}
                {recording ? (
                  <button
                    type="button"
                      className="relay-menu-row"
                    disabled={teachBusy}
                    onClick={() => {
                      setMoreOpen(false);
                      void stopTeach();
                    }}
                  >
                    <Square size={14} />
                    <span>停止并生成</span>
                  </button>
                ) : (
                  <button
                    type="button"
                      className="relay-menu-row"
                    disabled={recording || teachBusy}
                    onClick={() => {
                      setMoreOpen(false);
                      void startTeach();
                    }}
                  >
                    <GraduationCap size={14} />
                    <span>开始录制</span>
                  </button>
                )}
                {working ? (
                  <button
                    type="button"
                      className="relay-menu-row"
                    disabled={inputValue.trim() === '' && composerAttachments.length === 0}
                    onClick={() => {
                      setMoreOpen(false);
                      queueFromInput();
                    }}
                  >
                    <ListPlus size={14} />
                    <span>排队发送</span>
                  </button>
                ) : null}
              </div>
            ) : null}
          </div>
          <span className={connected ? 'relay-dot is-on' : 'relay-dot'} aria-hidden="true" />
        </div>
      </header>

      {error ? (
        <p className="relay-status relay-status-error relay-chat-error" role="alert">
          {error}
        </p>
      ) : null}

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

      <MessageList
        t={t}
        messages={chatMessages}
        actionsFor={actionsFor}
        onTurnAction={onTurnAction}
        onOpenImage={openAttachment}
        markdownRenderers={markdownRenderers}
        emptyTitle="开始新的对话"
        emptyHint="在下方输入内容，随时开始提问"
        streaming={pendingStreaming}
      />

      {chatMessages.length === 0 && suggestionPrompts.length > 0 ? (
        <div className="relay-suggestions relay-chat-suggestions">
          {suggestionPrompts.map((prompt) => (
            <button key={prompt} type="button" className="relay-suggestion" onClick={() => setInputValue(prompt)}>
              {prompt}
            </button>
          ))}
        </div>
      ) : null}

      {chips.length > 0 ? (
        <div className="relay-chips relay-chat-chips">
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

      {teachSteps.length > 0 || tutorial !== '' ? (
        <section className="relay-card relay-chat-teach" aria-label="教学录制">
          <div className="relay-session-head">
            <h2 className="relay-card-title">教学录制</h2>
            <span className="relay-status">{recording ? '录制中' : `已录制 ${teachSteps.length} 步`}</span>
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
          {tutorial !== '' ? <pre className="relay-tutorial">{tutorial}</pre> : null}
        </section>
      ) : null}

      {downloads.length > 0 ? (
        <div className="relay-downloads" aria-label="下载跟踪">
          <div className="relay-downloads-head">
            <span>下载</span>
            <button
              type="button"
              className="relay-chip-remove"
              title="清空下载"
              aria-label="清空下载"
              onClick={() => setDownloads([])}
            >
              ×
            </button>
          </div>
          {downloads.map((item) => {
            const percent =
              typeof item.totalBytes === 'number' && item.totalBytes > 0 && typeof item.bytesReceived === 'number'
                ? Math.min(100, Math.round((item.bytesReceived / item.totalBytes) * 100))
                : null;
            const stateLabel = item.error
              ? '失败'
              : item.state === 'complete'
                ? '完成'
                : item.state === 'interrupted'
                  ? '中断'
                  : percent !== null
                    ? `${percent}%`
                    : '下载中';
            return (
              <div key={item.id} className={`relay-download-row is-${item.state ?? 'in_progress'}`}>
                <span className="relay-download-name" title={item.filename}>
                  {item.filename ?? `下载 ${item.id}`}
                </span>
                <span className="relay-download-state">{stateLabel}</span>
              </div>
            );
          })}
        </div>
      ) : null}

      <Composer
        t={t}
        value={inputValue}
        onChange={setInputValue}
        onSend={handleComposerSend}
        onStop={handleStop}
        streaming={working}
        placeholder="询问这个页面，Enter 发送"
        models={chatModels}
        selectedModelId={modelKey}
        onSelectModel={(model) => setModelKey(model.id)}
        attachments={composerAttachments}
        onPickImages={() => fileInputRef.current?.click()}
        onRemoveAttachment={onRemoveAttachment}
        onOpenImage={openAttachment}
        onPasteFiles={uploadFiles}
        onDropFiles={uploadFiles}
        slashCommands={slashCommands}
      />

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
