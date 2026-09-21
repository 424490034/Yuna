/**
 * OpenClaw App Component
 * Adapted from YuanX's App.tsx for embedding
 */
import { Component, useEffect, useState, useRef } from 'react';
import type { CSSProperties, ErrorInfo, ReactNode } from 'react';
import { TooltipProvider } from './components/ui/tooltip';
import { MainLayout } from './components/layout/MainLayout';
import { Chat } from './pages/Chat';
import { Agents } from './pages/Agents';
import { Channels } from './pages/Channels';
import { Skills } from './pages/Skills';
import { Cron } from './pages/Cron';
import { Settings } from './pages/Settings';
import { Models } from './pages/Models';
import { ControlPanel } from './pages/ControlPanel';
import { GroupChat } from './pages/GroupChat';
import { Bindings } from './pages/Bindings';
import { ImageGenerationPage } from './pages/ImageGeneration';
import { Setup } from './pages/Setup';
import { SubagentsMonitor } from './pages/SubagentsMonitor';
import { useGatewayStore } from './stores/gateway';
import { useChatStore } from './stores/chat';
import { useChatCompatStore } from './stores/chat-compat';
import { useUpdateStore } from './stores/update';
import { useGatewayStatus } from './apis/gateway';
import { useProviderSnapshot } from './hooks/useProviderSnapshot';
import { useResizeDetector } from 'react-resize-detector';
import { WindowWrapperConfigProvider } from '../../providers/windowWrapperConfig';
import { ExecApprovalDialog } from './components/exec-approval';
import { UpdateNotifier } from './components/update/UpdateNotifier';
import {
  useExecApprovalSubscription,
  useExecApprovalDialog,
} from './hooks/useExecApproval';
import { WebBrowserAnchor } from '../../components/web-browser/WebBrowserAnchor';
import { WebBrowserHost } from '../../components/web-browser/WebBrowserHost';

/**
 * 错误边界组件
 * 捕获子组件渲染错误并显示错误信息
 */
class ErrorBoundary extends Component<
  { children: ReactNode },
  { hasError: boolean; error: Error | null }
> {
  constructor(props: { children: ReactNode }) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error: Error) {
    return { hasError: true, error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('OpenClaw Error Boundary caught error:', error, info);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div
          style={{
            padding: '40px',
            color: 'hsl(var(--destructive))',
            background: 'hsl(var(--card))',
            minHeight: '100%',
            fontFamily: 'monospace',
          }}
        >
          <h1 style={{ fontSize: '24px', marginBottom: '16px' }}>出小差了</h1>
          <pre
            style={{
              whiteSpace: 'pre-wrap',
              wordBreak: 'break-all',
              background: 'hsl(var(--background))',
              padding: '16px',
              borderRadius: '8px',
              fontSize: '14px',
            }}
          >
            {this.state.error?.message}
            {'\n\n'}
            {this.state.error?.stack}
          </pre>
          <button
            onClick={() => {
              this.setState({ hasError: false, error: null });
            }}
            style={{
              marginTop: '16px',
              padding: '8px 16px',
              background: 'hsl(var(--primary))',
              color: 'hsl(var(--primary-foreground))',
              border: 'none',
              borderRadius: '6px',
              cursor: 'pointer',
            }}
          >
            重试
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

const WrapperID = 'openclaw-wrapper';

export function App() {
  const { width, height, ref } = useResizeDetector();

  /* 窗口实际尺寸 CSS 变量：OpenClaw 是小窗口，禁止使用 vh/vw（外部宽度动态，
     视口单位会以整个桌面作为参考依据）。这里把窗口真实像素尺寸暴露为 --ocw-w/--ocw-h，
     供内部 UI 用 var() 引用，随窗口尺寸动态变化。 */
  const ocwVars = {
    '--ocw-w': `${width ?? window.innerWidth}px`,
    '--ocw-h': `${height ?? window.innerHeight}px`,
  } as CSSProperties;

  const initEventSubscriptions = useGatewayStore(
    (state) => state.initEventSubscriptions,
  );
  const setGatewayStatus = useGatewayStore((state) => state.setStatus);
  const setGatewayInitialized = useGatewayStore(
    (state) => state.setInitialized,
  );
  const [, gatewayStatusFetch] = useGatewayStatus();
  /* 防止重复初始化 */
  const gatewayInitedRef = useRef(false);
  const { refreshSnapshot: initProviders } = useProviderSnapshot();
  /* 加载会话列表（含默认模型信息） */
  const loadSessions = useChatStore((state) => state.loadSessions);
  /* 加载模型目录（v0.5.3 后改由 compat store 提供，委托 /openclaw/models/catalog） */
  const loadModelCatalog = useChatCompatStore((state) => state.loadModelCatalog);

  /* 初始化 Gateway 事件订阅和状态 */
  useEffect(() => {
    if (gatewayInitedRef.current) return;
    gatewayInitedRef.current = true;
    initEventSubscriptions();
    gatewayStatusFetch()
      .then((res) => {
        const data = res.data;
        setGatewayStatus({
          state: data.state,
          port: data.port ?? 18789,
          pid: data.pid,
          error: data.error,
        });
        setGatewayInitialized(true);
        /* Gateway 就绪后加载会话列表和模型目录 */
        if (data.state === 'running') {
          loadSessions().catch(() => {});
          loadModelCatalog().catch(() => {});
        }
      })
      .catch((err) => {
        console.error('Failed to fetch gateway status:', err);
        setGatewayInitialized(true);
      });
  }, [
    initEventSubscriptions,
    gatewayStatusFetch,
    setGatewayStatus,
    setGatewayInitialized,
    loadSessions,
    loadModelCatalog,
  ]);

  useEffect(() => {
    initProviders();
  }, [initProviders]);

  /* 初始化更新状态（版本 / 状态 / 事件监听） */
  const initUpdate = useUpdateStore((state) => state.init);
  useEffect(() => {
    initUpdate().catch(() => {});
  }, [initUpdate]);

  /** 订阅审批事件流 */
  useExecApprovalSubscription();
  /** 审批对话框控制 */
  const { open: approvalOpen } = useExecApprovalDialog();

  const [activePage, setActivePage] = useState<string>('chat');

  const renderPage = () => {
    switch (activePage) {
      case 'chat':
        return <Chat />;
      case 'models':
        return <Models />;
      case 'agents':
        return <Agents />;
      case 'channels':
        return <Channels />;
      case 'skills':
        return <Skills />;
      case 'cron':
        return <Cron />;
      case 'settings':
        return <Settings />;
      case 'controlPanel':
        return <ControlPanel />;
      case 'groupChat':
        return <GroupChat />;
      case 'bindings':
        return <Bindings />;
      case 'imageGeneration':
        return <ImageGenerationPage />;
      case 'setup':
        return <Setup />;
      case 'subagentsMonitor':
        return <SubagentsMonitor />;
      default:
        return <Chat />;
    }
  };

  return (
    <WindowWrapperConfigProvider id={WrapperID} width={width} height={height}>
      {/* 该包裹层把 --ocw-w/--ocw-h 传给全部后代（含 fixed 浮层），
          替换 vh/vw 后所有 UI 都以窗口为参考依据 */}
      <div style={{ width: '100%', height: '100%', ...ocwVars }}>
        <ErrorBoundary>
          <TooltipProvider delayDuration={300}>
            <div
              id={WrapperID}
              ref={ref}
              style={{
                display: 'flex',
                flexDirection: 'column',
                height: '100%',
                width: '100%',
              }}
            >
              <MainLayout onNavigate={setActivePage} activePage={activePage}>
                {renderPage()}
              </MainLayout>
            </div>
          </TooltipProvider>
        </ErrorBoundary>

        {/* 全局执行审批对话框 */}
        <ExecApprovalDialog open={approvalOpen} />
        {/* 全局更新提示 */}
        <UpdateNotifier />
        {/* Web Browser 锚点容器 */}
        <WebBrowserAnchor />
        {/* Web Browser 覆盖层 */}
        <WebBrowserHost />
      </div>
    </WindowWrapperConfigProvider>
  );
}
