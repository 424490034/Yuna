// info 侧栏 React 版根组件：连接 worker 端口、维护会话状态、渲染头部/记录/输入
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  ActiveTabInfo,
  CaptureResult,
  CapturedImage,
  ChatMessage,
  PanelFrame,
  PanelModel,
} from './types';
import { WorkerPort } from './port';

/** 建立会话等待超时（毫秒） */
const SESSION_TIMEOUT_MS = 15000;

/** 侧栏对话根组件 */
export function App() {
  /** 对话气泡列表 */
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  /** 是否生成中 */
  const [working, setWorking] = useState(false);
  /** 后台连接状态 */
  const [connected, setConnected] = useState(false);
  /** 专属工作区根 */
  const [workspace, setWorkspace] = useState('');
  /** 可用模型 */
  const [models, setModels] = useState<PanelModel[]>([]);
  /** 选中的模型键（空串表示会话默认） */
  const [modelKey, setModelKey] = useState('');
  /** 暂存截图（随下条消息发送） */
  const [pendingImage, setPendingImage] = useState<CapturedImage | null>(null);
  /** 截图进行中 */
  const [capturing, setCapturing] = useState(false);
  /** 错误提示 */
  const [error, setError] = useState('');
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

  /** 生成下一条气泡 id */
  const nextId = useCallback((prefix: string): string => {
    idRef.current += 1;
    return `${prefix}-${idRef.current}`;
  }, []);

  /** 追加助手增量 */
  const appendDelta = useCallback(
    (text: string, thinking: boolean) => {
      setMessages((prev) => {
        const last = prev[prev.length - 1];
        if (last && last.role === 'assistant' && last.status === 'streaming') {
          const updated: ChatMessage = { ...last, text: last.text + text };
          return [...prev.slice(0, -1), updated];
        }
        return [...prev, { id: nextId('a'), role: 'assistant', text, status: 'streaming', thinking }];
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
          readyWaitersRef.current.splice(0).forEach((resolve) => resolve(frame.sessionKey));
          return;
        case 'models':
          setModels(frame.models);
          return;
        case 'delta':
          appendDelta(frame.text, frame.kind === 'thinking');
          return;
        case 'done':
          finishAssistant(frame.status === 'aborted' ? 'aborted' : 'done');
          return;
        case 'error':
          setWorking(false);
          setError(frame.message);
          return;
        default:
          return;
      }
    },
    [appendDelta, finishAssistant],
  );

  /** 建立连接并拉取模型目录 */
  useEffect(() => {
    const port = new WorkerPort(applyFrame, setConnected);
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
  }, [applyFrame]);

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
  const send = useCallback(async () => {
    const text = draft.trim();
    if (!text || working) {
      return;
    }
    const port = portRef.current;
    if (!port) {
      setError('后台服务未连接');
      return;
    }
    setError('');
    setWorking(true);
    setDraft('');
    setMessages((prev) => [...prev, { id: nextId('u'), role: 'user', text }]);
    try {
      const sessionKey = await ensureSession();
      await port.request({
        op: 'send',
        sessionKey,
        text,
        ...(modelKey ? { model: modelKey } : {}),
        ...(pendingImage ? { images: [pendingImage] } : {}),
      });
      // info 截图随消息一次性消费：发送成功后清空
      setPendingImage(null);
    } catch (sendError) {
      setWorking(false);
      setError(sendError instanceof Error ? sendError.message : String(sendError));
    }
  }, [draft, working, ensureSession, modelKey, pendingImage, nextId]);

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
        <span className={connected ? 'relay-dot is-on' : 'relay-dot'} aria-hidden="true" />
      </header>
      {error ? <p className="relay-status relay-status-error">{error}</p> : null}
      <section className="relay-card relay-transcript-card" aria-label="对话记录">
        <ol className="relay-transcript">
          {renderedMessages.map((message) => (
            <li key={message.id} className={`relay-msg relay-msg-${message.role}`}>
              <span className={message.thinking ? 'relay-msg-text relay-msg-thinking' : 'relay-msg-text'}>
                {message.text}
              </span>
            </li>
          ))}
        </ol>
      </section>
      <section className="relay-card">
        {pendingImage ? (
          <div className="relay-capture-chip">
            <img
              className="relay-capture-thumb"
              src={`data:${pendingImage.mimeType};base64,${pendingImage.data}`}
              alt="待发送截图"
            />
            <button type="button" className="relay-button" onClick={() => setPendingImage(null)}>
              移除截图
            </button>
          </div>
        ) : null}
        <textarea
          className="relay-textarea"
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          placeholder="输入消息…"
          aria-label="消息输入"
        />
        <div className="relay-actions">
          <select
            className="relay-select"
            aria-label="选择模型"
            value={modelKey}
            onChange={(event) => setModelKey(event.target.value)}
            disabled={working}
          >
            <option value="">默认模型</option>
            {models.map((model) => (
              <option key={model.key} value={model.key}>
                {model.name}
              </option>
            ))}
          </select>
          <button
            type="button"
            className="relay-button"
            onClick={() => void capture()}
            disabled={capturing || working}
          >
            {capturing ? '截图中…' : '截图'}
          </button>
          {working ? (
            <button type="button" className="relay-button" onClick={cancel}>
              停止
            </button>
          ) : (
            <button
              type="button"
              className="relay-button relay-button-primary"
              onClick={() => void send()}
            >
              发送
            </button>
          )}
        </div>
      </section>
    </main>
  );
}
