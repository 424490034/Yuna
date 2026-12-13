// info 侧栏 React 版根组件：连接 worker 端口、维护会话状态、渲染头部/记录/输入
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  ActiveTabInfo,
  CaptureResult,
  CapturedImage,
  ChatMessage,
  PanelFrame,
  PanelModel,
  PanelPastSession,
  PanelTheme,
} from './types';
import { WorkerPort, loadPanelStore, savePanelStore } from './port';
import { composePrompt, filterModels, groupModels, tabContextTag, type TabChip } from './composer';
import { describeStep, generateTutorial, type TeachStep } from './tutorial';
import { encodeGif } from './gifExport';

/** 建立会话等待超时（毫秒） */
const SESSION_TIMEOUT_MS = 15000;

/** 待发送回合快照（生成中排队，收尾后自动发送） */
interface QueuedSend {
  /** 气泡展示文本 */
  displayText: string;
  /** 实际发送文本（含标签上下文） */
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
  /** 对话气泡列表 */
  const [messages, setMessages] = useState<ChatMessage[]>([]);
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
  /** 选中的模型键（空串表示会话默认） */
  const [modelKey, setModelKey] = useState('');
  /** 模型搜索词 */
  const [modelQuery, setModelQuery] = useState('');
  /** 标签上下文 chips */
  const [chips, setChips] = useState<TabChip[]>([]);
  /** 暂存截图（随下条消息发送） */
  const [pendingImage, setPendingImage] = useState<CapturedImage | null>(null);
  /** 上传图片（随下条消息的 image_ref 部件发送） */
  const [pendingUploads, setPendingUploads] = useState<CapturedImage[]>([]);
  /** 截图进行中 */
  const [capturing, setCapturing] = useState(false);
  /** 图片预览地址（lightbox） */
  const [lightboxSrc, setLightboxSrc] = useState('');
  /** 教学录制步骤 */
  const [teachSteps, setTeachSteps] = useState<TeachStep[]>([]);
  /** 是否录制中 */
  const [recording, setRecording] = useState(false);
  /** 生成的教程文本 */
  const [tutorial, setTutorial] = useState('');
  /** 教学请求进行中 */
  const [teachBusy, setTeachBusy] = useState(false);
  /** 是否已完成持久化状态恢复 */
  const [hydrated, setHydrated] = useState(false);
  /** 历史会话 */
  const [pastSessions, setPastSessions] = useState<PanelPastSession[]>([]);
  /** 是否展开历史会话 */
  const [showHistory, setShowHistory] = useState(false);
  /** 是否展开状态设置 */
  const [showSettings, setShowSettings] = useState(false);
  /** 错误提示 */
  const [error, setError] = useState('');
  /** 工具活动提示 */
  const [toolActivity, setToolActivity] = useState('');
  /** 是否正在录制 GIF */
  const [gifRecording, setGifRecording] = useState(false);
  /** 已录制 GIF 帧数 */
  const [gifFrameCount, setGifFrameCount] = useState(0);
  /** 输入草稿 */
  const [draft, setDraft] = useState('');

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
  /** GIF 帧缓冲 */
  const gifFramesRef = useRef<Array<{ data: Uint8ClampedArray; width: number; height: number }>>(
    [],
  );
  /** GIF 录制定时器 */
  const gifTimerRef = useRef<number | null>(null);
  /** GIF 录制中标志 */
  const gifRecordingRef = useRef(false);

  /** 生成下一条气泡 id */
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

  /** 追加助手增量（思考与正文分离） */
  const appendDelta = useCallback(
    (text: string, thinking: boolean) => {
      setMessages((prev) => {
        const last = prev[prev.length - 1];
        if (last && last.role === 'assistant' && last.status === 'streaming') {
          const updated: ChatMessage = thinking
            ? { ...last, thinkingText: (last.thinkingText ?? '') + text }
            : { ...last, text: last.text + text };
          return [...prev.slice(0, -1), updated];
        }
        return [
          ...prev,
          thinking
            ? { id: nextId('a'), role: 'assistant', text: '', status: 'streaming', thinkingText: text }
            : { id: nextId('a'), role: 'assistant', text, status: 'streaming' },
        ];
      });
    },
    [nextId],
  );

  /** 收尾助手气泡 */
  const finishAssistant = useCallback((status: 'done' | 'aborted') => {
    setMessages((prev) => {
      const last = prev[prev.length - 1];
      if (last && last.role === 'assistant' && last.status === 'streaming') {
        return [...prev.slice(0, -1), { ...last, status }];
      }
      return prev;
    });
    setWorking(false);
  }, []);

  /** 追加系统提示气泡 */
  const appendSystem = useCallback(
    (text: string) => {
      setMessages((prev) => [...prev, { id: nextId('s'), role: 'system', text }]);
    },
    [nextId],
  );

  /** 应用主题到文档（明暗 + 强调/背景/前景覆写） */
  const applyTheme = useCallback((theme: PanelTheme | undefined) => {
    if (!theme) {
      return;
    }
    lastThemeRef.current = theme;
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
          applyTheme(frame.theme);
          readyWaitersRef.current.splice(0).forEach((resolve) => resolve(frame.sessionKey));
          return;
        case 'theme':
          applyTheme(frame);
          return;
        case 'models':
          setModels(frame.models);
          return;
        case 'pastSessions':
          setPastSessions(frame.sessions);
          return;
        case 'delta':
          appendDelta(frame.text, frame.kind === 'thinking');
          return;
        case 'tool':
          setToolActivity(
            frame.status === 'result'
              ? ''
              : frame.status === 'call'
                ? '工具调用中…'
                : '工具执行中…',
          );
          return;
        case 'done': {
          const aborted = frame.status === 'aborted';
          finishAssistant(aborted ? 'aborted' : 'done');
          setToolActivity('');
          // info 中止时取回未发送队列到输入框
          if (aborted && queueRef.current.length > 0) {
            const pending = queueRef.current;
            setDraft(
              (prev) => (prev ? prev + '\n' : '') + pending.map((item) => item.displayText).join('\n'),
            );
            setQueue([]);
          }
          return;
        }
        case 'error':
          setWorking(false);
          setToolActivity('');
          setError(frame.message);
          return;
        default:
          return;
      }
    },
    [appendDelta, finishAssistant, applyTheme],
  );

  /** 建立连接并拉取模型目录 */
  useEffect(() => {
    const port = new WorkerPort(applyFrame, setConnected, handleTeachStep);
    portRef.current = port;
    port.connect();
    port
      .request({ op: 'models' })
      .then((result) => {
        if (Array.isArray(result)) {
          setModels(result as PanelModel[]);
        }
      })
      .catch(() => undefined);
    return () => {
      portRef.current = null;
    };
  }, [applyFrame, handleTeachStep]);

  /** 恢复持久化记录与模型（仅一次） */
  useEffect(() => {
    let cancelled = false;
    loadPanelStore()
      .then((stored) => {
        if (cancelled || !stored) {
          return;
        }
        const storedMessages = Array.isArray(stored.messages) ? (stored.messages as ChatMessage[]) : [];
        if (storedMessages.length > 0) {
          setMessages(
            storedMessages.map((message) =>
              message.status === 'streaming' ? { ...message, status: 'done' } : message,
            ),
          );
        }
        if (typeof stored.modelKey === 'string') {
          setModelKey(stored.modelKey);
        }
        if (stored.theme && typeof stored.theme === 'object') {
          applyTheme(stored.theme as PanelTheme);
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

  /** 变更后延迟持久化记录与模型 */
  useEffect(() => {
    if (!hydrated) {
      return;
    }
    const timer = setTimeout(() => {
      void savePanelStore({ messages, modelKey, theme: lastThemeRef.current });
    }, 200);
    return () => clearTimeout(timer);
  }, [messages, modelKey, hydrated]);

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
      port.request({ op: 'open', title: '浏览器对话' }).catch((openError: unknown) => {
        clearTimeout(timer);
        reject(openError instanceof Error ? openError : new Error(String(openError)));
      });
    });
  }, []);

  /** 提交输入 */
  /** 由当前输入构建待发送回合快照 */
  const buildPayload = useCallback((): QueuedSend | null => {
    const text = draft.trim();
    if (!text) {
      return null;
    }
    const tags = chips.map((chip) => tabContextTag(chip)).filter((tag) => tag.length > 0);
    return {
      displayText: text,
      sendText: composePrompt(tags, text),
      model: modelKey,
      images: pendingImage ? [pendingImage] : [],
      uploads: pendingUploads,
    };
  }, [draft, chips, modelKey, pendingImage, pendingUploads]);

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
      setMessages((prev) => [...prev, { id: nextId('u'), role: 'user', text: payload.displayText }]);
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

  /** 提交输入（空闲时直接发送） */
  const send = useCallback(async () => {
    if (working) {
      return;
    }
    const payload = buildPayload();
    if (!payload) {
      return;
    }
    setDraft('');
    setPendingImage(null);
    setPendingUploads([]);
    await dispatch(payload);
  }, [working, buildPayload, dispatch]);

  /** 生成中排队（收尾后自动发送） */
  const enqueue = useCallback(() => {
    const payload = buildPayload();
    if (!payload) {
      return;
    }
    setQueue((prev) => [...prev, payload]);
    setDraft('');
    setPendingImage(null);
    setPendingUploads([]);
  }, [buildPayload]);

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

  /** 同步队列镜像（供事件回调读取最新队列） */
  useEffect(() => {
    queueRef.current = queue;
  }, [queue]);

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
      const result = (await port.request({
        op: 'capture',
        tabId,
        mode: 'viewport',
      })) as CaptureResult | null;
      const image = result?.image;
      if (image && typeof image.data === 'string' && typeof image.mimeType === 'string') {
        setPendingImage({ data: image.data, mimeType: image.mimeType });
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
      }
    } catch (captureError) {
      setError(captureError instanceof Error ? captureError.message : String(captureError));
    } finally {
      setCapturing(false);
    }
  }, []);

  /** 把基准图解码为 RGBA 帧 */
  const decodeCaptured = useCallback(
    async (
      image: CapturedImage,
    ): Promise<{ data: Uint8ClampedArray; width: number; height: number } | null> => {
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

  /** 停止录制并导出 GIF */
  const stopGif = useCallback(() => {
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
      const bytes = encodeGif(
        frames.map((frame) => ({ ...frame, delayMs: 400 })),
      );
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
        stopGif();
      }
    };
    void tick();
  }, [decodeCaptured, stopGif]);

  /** 读取上传图片文件为附件 */
  const uploadFiles = useCallback((files: FileList | null) => {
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
      const chip: TabChip = {
        target: `yuna-tab-${tab.tabId}`,
        url: tab.url,
        title: tab.title,
        viewport: null,
      };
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

  /** 新建会话（重置记录并开新线程） */
  const newConversation = useCallback(() => {
    sessionKeyRef.current = '';
    setMessages([]);
    setPendingImage(null);
    setError('');
    setWorking(false);
    const port = portRef.current;
    if (port) {
      port.request({ op: 'open', title: '浏览器对话' }).catch((openError: unknown) => {
        setError(openError instanceof Error ? openError.message : String(openError));
      });
    }
  }, []);

  /** 展开/收起历史会话（展开时拉取） */
  const toggleHistory = useCallback(() => {
    setShowHistory((prev) => {
      const next = !prev;
      if (next) {
        const port = portRef.current;
        if (port) {
          void port.request({ op: 'pastSessions', cwds: [] }).catch(() => undefined);
        }
      }
      return next;
    });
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

  /** 恢复一个历史会话 */
  const resumeSession = useCallback((id: string) => {
    sessionKeyRef.current = '';
    setMessages([]);
    setPendingImage(null);
    setPendingUploads([]);
    setError('');
    setWorking(false);
    setShowHistory(false);
    const port = portRef.current;
    if (port) {
      port.request({ op: 'open', title: '浏览器对话', resume: id }).catch((openError: unknown) => {
        setError(openError instanceof Error ? openError.message : String(openError));
      });
    }
  }, []);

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
          appendSystem('可用命令：/help /new /clear /capture /teach /model /tabs（/compact 等透传后端）');
          return true;
        case 'new':
          newConversation();
          return true;
        case 'clear':
          setMessages([]);
          return true;
        case 'capture':
          void capture();
          return true;
        case 'teach':
          void startTeach();
          return true;
        case 'tabs':
          void addTab();
          appendSystem('已添加当前标签为上下文');
          return true;
        case 'model':
          appendSystem(
            models.length > 0
              ? '可用模型：' + models.map((item) => item.key).join('、')
              : '尚未获取模型目录',
          );
          return true;
        default:
          return false;
      }
    },
    [appendSystem, newConversation, capture, startTeach, addTab, models],
  );

  /** 提交输入（客户端命令优先，未知斜杠透传后端） */
  const submitComposer = useCallback(() => {
    const text = draft.trim();
    if (!text) {
      return;
    }
    if (text.startsWith('/') && runCommand(text)) {
      setDraft('');
      return;
    }
    if (working) {
      enqueue();
    } else {
      void send();
    }
  }, [draft, working, runCommand, enqueue, send]);

  /** 停止当前回合 */
  const cancel = useCallback(() => {
    const port = portRef.current;
    const sessionKey = sessionKeyRef.current;
    if (port && sessionKey) {
      port.request({ op: 'cancel', sessionKey }).catch(() => undefined);
    }
  }, []);

  /** 记录视图（随 messages 变化） */
  const renderedMessages = useMemo(() => messages, [messages]);

  return (
    <main className="relay-panel">
      <header className="relay-header">
        <div className="relay-header-main">
          <h1 className="relay-title">Yuna 侧栏</h1>
          <p className="relay-subtitle">{workspace ? `工作区：${workspace}` : '浏览器当前页面随手记'}</p>
        </div>
        <div className="relay-header-right">
          <button type="button" className="relay-button" onClick={toggleHistory}>
            历史会话
          </button>
          <button type="button" className="relay-button" onClick={newConversation}>
            新对话
          </button>
          <button type="button" className="relay-button" onClick={() => setShowSettings((v) => !v)}>
            设置
          </button>
          <span className={connected ? 'relay-dot is-on' : 'relay-dot'} aria-hidden="true" />
        </div>
      </header>
      {error ? <p className="relay-status relay-status-error">{error}</p> : null}
      {showSettings ? (
        <section className="relay-card" aria-label="状态设置">
          <div className="relay-session-head">
            <h2 className="relay-card-title">状态</h2>
            <button type="button" className="relay-button" onClick={refreshModels}>
              刷新模型
            </button>
          </div>
          <ul className="relay-status-list">
            <li className="relay-status-row">
              <span>连接</span>
              <span>{connected ? '已连接' : '未连接'}</span>
            </li>
            <li className="relay-status-row">
              <span>工作区</span>
              <span>{workspace || '未建立会话'}</span>
            </li>
            <li className="relay-status-row">
              <span>可用模型</span>
              <span>{models.length}</span>
            </li>
            <li className="relay-status-row">
              <span>排队</span>
              <span>{queue.length}</span>
            </li>
          </ul>
        </section>
      ) : null}
      {showHistory ? (
        <section className="relay-card" aria-label="历史会话">
          <div className="relay-session-head">
            <h2 className="relay-card-title">历史会话</h2>
            <span className="relay-status">{pastSessions.length} 条</span>
          </div>
          {pastSessions.length === 0 ? (
            <p className="relay-status">暂无历史会话</p>
          ) : (
            <ol className="relay-history">
              {pastSessions.map((session) => (
                <li key={session.id}>
                  <button
                    type="button"
                    className="relay-history-item"
                    onClick={() => resumeSession(session.id)}
                  >
                    <span className="relay-history-title">{session.title}</span>
                    <span className="relay-history-prompt">{session.prompt}</span>
                  </button>
                </li>
              ))}
            </ol>
          )}
        </section>
      ) : null}
      <section className="relay-card relay-transcript-card" aria-label="对话记录">
        <ol className="relay-transcript">
          {renderedMessages.map((message) => (
            <li key={message.id} className={`relay-msg relay-msg-${message.role}`}>
              {message.thinkingText ? (
                <details className="relay-thinking">
                  <summary>思考</summary>
                  <span className="relay-thinking-text">{message.thinkingText}</span>
                </details>
              ) : null}
              {message.text ? <span className="relay-msg-text">{message.text}</span> : null}
            </li>
          ))}
        </ol>
        {toolActivity ? <p className="relay-tool">{toolActivity}</p> : null}
      </section>
      <section className="relay-card">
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
            <img
              className="relay-capture-thumb"
              src={`data:${pendingImage.mimeType};base64,${pendingImage.data}`}
              alt="待发送截图"
              onClick={() => setLightboxSrc(`data:${pendingImage.mimeType};base64,${pendingImage.data}`)}
            />
            <button type="button" className="relay-button" onClick={() => setPendingImage(null)}>
              移除截图
            </button>
          </div>
        ) : null}
        {pendingUploads.length > 0 ? (
          <div className="relay-capture-chip">
            {pendingUploads.map((upload, index) => (
              <span key={`upload-${index}`} className="relay-upload-item">
                <img
                  className="relay-capture-thumb"
                  src={`data:${upload.mimeType};base64,${upload.data}`}
                  alt={`待发送图片 ${index + 1}`}
                  onClick={() => setLightboxSrc(`data:${upload.mimeType};base64,${upload.data}`)}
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
        <textarea
          className="relay-textarea"
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
              event.preventDefault();
              submitComposer();
            }
          }}
          onDragOver={(event) => event.preventDefault()}
          onDrop={(event) => {
            event.preventDefault();
            uploadFiles(event.dataTransfer.files);
          }}
          onPaste={(event) => {
            if (event.clipboardData && event.clipboardData.files.length > 0) {
              uploadFiles(event.clipboardData.files);
            }
          }}
          placeholder="输入消息…"
          aria-label="消息输入"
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
          <button
            type="button"
            className="relay-button"
            onClick={() => fileInputRef.current?.click()}
            disabled={working}
          >
            上传图片
          </button>
          <button type="button" className="relay-button" onClick={() => void addTab()} disabled={working}>
            添加当前标签
          </button>
          <button
            type="button"
            className="relay-button"
            onClick={() => void capture()}
            disabled={capturing || working}
          >
            {capturing ? '截图中…' : '截图'}
          </button>
          <button
            type="button"
            className="relay-button"
            onClick={() => void regionCapture('region')}
            disabled={capturing || working}
          >
            框选截图
          </button>
          <button
            type="button"
            className="relay-button"
            onClick={() => void regionCapture('element')}
            disabled={capturing || working}
          >
            元素截图
          </button>
          {gifRecording ? (
            <button type="button" className="relay-button" onClick={stopGif}>
              停止GIF({gifFrameCount})
            </button>
          ) : (
            <button
              type="button"
              className="relay-button"
              onClick={() => void startGif()}
              disabled={working || capturing}
            >
              录制GIF
            </button>
          )}
          {working ? (
            <>
              <button
                type="button"
                className="relay-button"
                onClick={enqueue}
                disabled={draft.trim().length === 0}
              >
                {queue.length > 0 ? `排队(${queue.length})` : '排队'}
              </button>
              <button type="button" className="relay-button" onClick={cancel}>
                停止
              </button>
            </>
          ) : (
            <button
              type="button"
              className="relay-button relay-button-primary"
              onClick={submitComposer}
            >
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
          <button
            type="button"
            className="relay-button"
            onClick={() => void startTeach()}
            disabled={recording || teachBusy}
          >
            {teachBusy && !recording ? '启动中…' : '开始录制'}
          </button>
          <button
            type="button"
            className="relay-button"
            onClick={() => void stopTeach()}
            disabled={!recording || teachBusy}
          >
            {teachBusy && recording ? '生成中…' : '停止并生成'}
          </button>
        </div>
        {teachSteps.length > 0 ? (
          <ol className="relay-teach-steps">
            {teachSteps.map((step, index) => (
              <li key={`${step.kind || 'step'}-${index}`}>
                {describeStep(step)}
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
      {lightboxSrc ? (
        <div
          className="relay-lightbox"
          role="dialog"
          aria-label="图片预览"
          onClick={(event) => {
            if (event.target === event.currentTarget) {
              setLightboxSrc('');
            }
          }}
        >
          <img className="relay-lightbox-img" src={lightboxSrc} alt="图片预览" />
        </div>
      ) : null}
    </main>
  );
}
