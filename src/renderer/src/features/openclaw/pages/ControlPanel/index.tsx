/**
 * ControlPanel Page
 * 总控台页面，使用 Webview 展示 OpenClaw 控制台
 * 采用柔和渐变+光效设计系统
 */
import { useEffect, useState, useCallback, useRef } from 'react';
import { ReloadOutlined, ExportOutlined } from '@ant-design/icons';
import { LoadingSpinner } from '../../components/common/LoadingSpinner';
import { StatusBadge } from '../../components/common/StatusBadge';
import { useGatewayStore } from '../../stores/gateway';
import { useGatewayControlUi } from '../../apis/gateway';
import { FeedbackState } from '../../components/common/FeedbackState';
import {
  ControlPanelContainer,
  ContentWrapper,
  HeaderSection,
  ActionButtonsContainer,
  StatusBadgeContainer,
  RefreshButton,
  PrimaryButton,
  WebviewContainer,
  WebviewContent,
  LoadingOverlay,
  LoadingContent,
  LoadingText,
  ErrorContainer,
} from './ControlPanelStyles';

/* 控制台信息类型 */
interface ControlUiInfo {
  url: string;
}

/* 页面状态类型 */
type PageState = 'loading' | 'ready' | 'error';

/* 总控台页面组件 */
export function ControlPanel() {
  /* 网关状态 */
  const gatewayStatus = useGatewayStore((state) => state.status);
  const isGatewayRunning = gatewayStatus.state === 'running';

  /* 控制台UI请求hook */
  const [, gatewayControlUiFetch] = useGatewayControlUi();
  /* 存储fetch函数引用，供useEffect使用 */
  const gatewayControlUiFetchRef = useRef(gatewayControlUiFetch);
  gatewayControlUiFetchRef.current = gatewayControlUiFetch;

  /* 控制台URL状态 */
  const [controlUiInfo, setControlUiInfo] = useState<ControlUiInfo | null>(
    null,
  );
  const [pageState, setPageState] = useState<PageState>('loading');
  const [errorMessage, setErrorMessage] = useState<string>('');
  const [isWebviewLoading, setIsWebviewLoading] = useState(false);

  /* Webview引用 */
  const webviewRef = useRef<WebviewElement | null>(null);

  /* 获取控制台URL */
  const fetchControlUiInfo = useCallback(async () => {
    if (!isGatewayRunning) {
      setPageState('error');
      setErrorMessage('网关未运行，请先启动网关');
      return;
    }

    setPageState('loading');
    setErrorMessage('');

    try {
      const response = await gatewayControlUiFetchRef.current();
      const result = response.data;

      if (result.url) {
        setControlUiInfo({ url: result.url });
        setPageState('ready');
      } else {
        setPageState('error');
        setErrorMessage('获取控制台地址失败: URL 为空');
      }
    } catch (err) {
      setPageState('error');
      setErrorMessage(`获取控制台地址失败: ${String(err)}`);
    }
  }, [isGatewayRunning]);

  /* fetchControlUiInfo 函数的 ref，避免 useEffect 依赖 useCallback */
  const fetchControlUiInfoRef = useRef(fetchControlUiInfo);
  fetchControlUiInfoRef.current = fetchControlUiInfo;

  /* 初始化时获取控制台URL */
  useEffect(() => {
    setControlUiInfo(null);
    const timer = setTimeout(() => {
      void fetchControlUiInfoRef.current();
    }, 500);

    return () => clearTimeout(timer);
  }, []);

  /* 刷新 Webview 页面 */
  const handleRefresh = useCallback(() => {
    if (webviewRef.current) {
      setIsWebviewLoading(true);
      (webviewRef.current as unknown as { reload: () => void }).reload();
    }
  }, []);

  /* 重新获取控制台URL */
  const handleReload = useCallback(() => {
    void fetchControlUiInfo();
  }, [fetchControlUiInfo]);

  /* 在外部浏览器打开 */
  const handleOpenExternal = useCallback(() => {
    if (controlUiInfo?.url) {
      window.electron?.openExternal(controlUiInfo.url);
    }
  }, [controlUiInfo]);

  /* Webview 加载完成 */
  const handleWebviewLoad = useCallback(() => {
    setIsWebviewLoading(false);
  }, []);

  /* 渲染加载状态 */
  if (pageState === 'loading') {
    return (
      <ControlPanelContainer>
        <ContentWrapper>
          <LoadingOverlay
            style={{ position: 'relative', background: 'transparent' }}
          >
            <LoadingContent>
              <LoadingSpinner size="lg" />
              <LoadingText>正在加载控制台...</LoadingText>
            </LoadingContent>
          </LoadingOverlay>
        </ContentWrapper>
      </ControlPanelContainer>
    );
  }

  /* 渲染错误状态 */
  if (pageState === 'error') {
    return (
      <ControlPanelContainer>
        <ContentWrapper>
          <ErrorContainer>
            <FeedbackState
              state="error"
              title="加载失败"
              description={errorMessage}
              action={
                <PrimaryButton onClick={handleReload}>
                  <ReloadOutlined style={{ fontSize: 14 }} />
                  重试
                </PrimaryButton>
              }
            />
          </ErrorContainer>
        </ContentWrapper>
      </ControlPanelContainer>
    );
  }

  /* 渲染控制台页面 */
  return (
    <ControlPanelContainer>
      <ContentWrapper>
        {/* 头部区域 */}
        <HeaderSection>
          <ActionButtonsContainer>
            {/* 网关状态指示器 */}
            <StatusBadgeContainer>
              <StatusBadge
                status={
                  gatewayStatus.state === 'running'
                    ? 'running'
                    : gatewayStatus.state === 'starting'
                      ? 'starting'
                      : gatewayStatus.state === 'error'
                        ? 'error'
                        : 'stopped'
                }
                label={
                  gatewayStatus.state === 'running'
                    ? '运行中'
                    : gatewayStatus.state === 'starting'
                      ? '启动中'
                      : gatewayStatus.state === 'error'
                        ? '错误'
                        : '已停止'
                }
              />
            </StatusBadgeContainer>

            {/* 工具栏按钮 */}
            <RefreshButton
              onClick={handleRefresh}
              disabled={!controlUiInfo}
              title="刷新页面"
            >
              <ReloadOutlined style={{ fontSize: 14 }} />
              刷新
            </RefreshButton>

            <RefreshButton onClick={handleReload} title="重新获取地址">
              <ReloadOutlined style={{ fontSize: 14 }} />
              重新获取
            </RefreshButton>

            {controlUiInfo && (
              <RefreshButton
                onClick={handleOpenExternal}
                title="在外部浏览器打开"
              >
                <ExportOutlined style={{ fontSize: 14 }} />
                外部打开
              </RefreshButton>
            )}
          </ActionButtonsContainer>
        </HeaderSection>

        {/* Webview 容器 */}
        <WebviewContainer>
          {/* 加载遮罩 */}
          {isWebviewLoading && (
            <LoadingOverlay>
              <LoadingContent>
                <LoadingSpinner size="md" />
                <LoadingText>正在加载...</LoadingText>
              </LoadingContent>
            </LoadingOverlay>
          )}

          {/* Webview 内容 */}
          {controlUiInfo && (
            <WebviewContent>
              <webview
                ref={(el) => {
                  if (el) {
                    webviewRef.current = el as unknown as WebviewElement;
                  }
                }}
                src={controlUiInfo.url}
                style={{ width: '100%', height: '100%', border: 'none' }}
                // eslint-disable-next-line react/no-unknown-property
                onLoad={handleWebviewLoad}
              />
            </WebviewContent>
          )}
        </WebviewContainer>
      </ContentWrapper>
    </ControlPanelContainer>
  );
}

/* Webview 元素类型定义 */
interface WebviewElement extends HTMLElement {
  src: string;
  reload: () => void;
}

export default ControlPanel;
