/**
 * OpenClaw 页面入口组件
 * 集成主题管理、引导页和主应用
 */
import React, {
  useState,
  useEffect,
  useCallback,
  useMemo,
  useRef,
} from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { AllReducers } from '../../reducers';
import styled from 'styled-components';
import MoveSize from '../../components/MoveSize';
import { App } from './App';
import { WindowWrapperConfigProvider } from '../../providers/windowWrapperConfig';
import { XProvider } from '@ant-design/x';
import { theme } from 'antd';
import {
  OpenClawThemeProvider,
  useOpenClawThemeContext,
} from './providers/OpenClawThemeProvider';
import {
  WelcomeGuideProvider,
  useWelcomeGuideContext,
} from './providers/WelcomeGuideContext';
import WelcomeGuide from './components/WelcomeGuide';
import Setup from './pages/Setup';
import { useSettingsStore } from './stores/settings';
import { useSettingsEdit, useSettingsGet } from './apis/settings';
import { LoadingOutlined } from '@ant-design/icons';

/* 加载中容器样式 */
const LoadingContainer = styled.div`
  display: flex;
  align-items: center;
  justify-content: center;
  height: 100%;
  width: 100%;
  font-size: 32px;
  color: hsl(var(--muted-foreground));
`;

/**
 * 引导页显示状态类型
 */
type GuideViewState = 'welcome' | 'setup';

/**
 * OpenClaw 内部内容组件
 * 在主题 Provider 内部渲染，可以使用主题上下文
 */
const OpenClawContent = () => {
  const dispatch = useDispatch();

  const wnapp = useSelector((state: AllReducers) => state.apps.openclaw);
  const { isDark } = useOpenClawThemeContext();
  const { showGuide, closeGuide } = useWelcomeGuideContext();
  const settingsLoading = useSettingsStore((state) => state.settingsLoading);
  const loadSettings = useSettingsStore((state) => state.loadSettings);
  const setSettingsLoading = useSettingsStore(
    (state) => state.setSettingsLoading,
  );
  const setupComplete = useSettingsStore((state) => state.setupComplete);
  const markSetupComplete = useSettingsStore(
    (state) => state.markSetupComplete,
  );
  const [shouldShowGuide, setShouldShowGuide] = useState(false);

  /* 设置查询 hook */
  const [
    { data: settingsData, loading: settingsQueryLoading },
  ] = useSettingsGet();

  /* 设置编辑 hook */
  const [, settingsEditFetch] = useSettingsEdit();
  const settingsEditFetchRef = useRef(settingsEditFetch);
  settingsEditFetchRef.current = settingsEditFetch;

  /* 引导页视图状态：welcome 显示欢迎页，setup 显示引导配置 */
  const [guideView, setGuideView] = useState<GuideViewState>('welcome');

  /* 设置数据加载完成后同步到 Store */
  useEffect(() => {
    if (settingsQueryLoading) {
      return;
    }

    if (settingsData) {
      loadSettings(settingsData);
      return;
    }

    setSettingsLoading(false);
  }, [
    settingsQueryLoading,
    settingsData,
    loadSettings,
    setSettingsLoading,
  ]);

  /* settings 加载完成后检查是否需要显示引导页 */
  useEffect(() => {
    if (!settingsLoading && !setupComplete) {
      setShouldShowGuide(true);
    }
  }, [settingsLoading, setupComplete]);

  /* 处理跳过引导，直接完成 */
  const handleGuideComplete = useCallback(() => {
    setShouldShowGuide(false);
    markSetupComplete();
    settingsEditFetchRef.current({ data: { setupComplete: true } }).catch(() => {});
    closeGuide();
  }, [markSetupComplete, closeGuide]);

  /* 处理开始引导配置 */
  const handleStartSetup = useCallback(() => {
    setGuideView('setup');
  }, []);

  /* 处理返回欢迎页 */
  const handleBackToWelcome = useCallback(() => {
    setGuideView('welcome');
  }, []);

  /* 处理跳过设置 */
  const handleSkip = useCallback(() => {
    setShouldShowGuide(false);
    markSetupComplete();
    settingsEditFetchRef.current({ data: { setupComplete: true } }).catch(() => {});
    closeGuide();
  }, [markSetupComplete, closeGuide]);

  /* 处理引导配置完成 */
  const handleSetupComplete = useCallback(() => {
    setShouldShowGuide(false);
    markSetupComplete();
    settingsEditFetchRef.current({ data: { setupComplete: true } }).catch(() => {});
    closeGuide();
  }, [markSetupComplete, closeGuide]);

  /* 根据主题选择 antd 算法 */
  const algorithm = useMemo(() => {
    return isDark ? theme.darkAlgorithm : theme.defaultAlgorithm;
  }, [isDark]);

  const toolClick = useCallback(() => {
    dispatch({
      type: wnapp.action,
      payload: 'front',
    });
  }, [dispatch, wnapp.action]);

  if (!wnapp) {
    return null;
  }

  const containerId = wnapp.icon + 'App';

  return (
    <WindowWrapperConfigProvider id={containerId}>
      <XProvider theme={{ algorithm }}>
        <Wrapper
          onClick={toolClick}
          className="msfiles floatTab dpShad relative"
          data-size={wnapp.size}
          data-max={wnapp.max}
          style={{
            ...(wnapp.size == 'cstm' ? wnapp.dim : null),
            borderRadius: wnapp.size === 'full' ? 0 : 12,
            zIndex: wnapp.z,
          }}
          data-hide={wnapp.hide}
        >
          {!wnapp.hide && (
            <>
              <MoveSize app={wnapp.action} />
              <div
                id={containerId}
                style={{
                  width: '100%',
                  height: '100%',
                  overflow: 'hidden',
                }}
              >
                {/* 设置加载中显示 Loading */}
                {settingsLoading && (
                  <LoadingContainer>
                    <LoadingOutlined />
                  </LoadingContainer>
                )}
                {/* 设置加载完成后再渲染内容 */}
                {!settingsLoading && (
                  <>
                    {/* 引导页覆盖层 */}
                    {(showGuide || shouldShowGuide) && (
                      <GuideOverlay>
                        {guideView === 'welcome' ? (
                          <WelcomeGuide
                            onComplete={handleGuideComplete}
                            onStartSetup={handleStartSetup}
                          />
                        ) : (
                          <SetupWrapper
                            onComplete={handleSetupComplete}
                            onBackToWelcome={handleBackToWelcome}
                            onSkip={handleSkip}
                          />
                        )}
                      </GuideOverlay>
                    )}
                    <App />
                  </>
                )}
              </div>
            </>
          )}
        </Wrapper>
      </XProvider>
    </WindowWrapperConfigProvider>
  );
};

/**
 * Setup 包装器组件 Props 接口
 */
interface SetupWrapperProps {
  onComplete: () => void;
  onBackToWelcome: () => void;
  onSkip: () => void;
}

/**
 * Setup 包装器组件
 * 监听 setupComplete 状态从 false 变为 true 时关闭引导页
 * @param props - 组件属性
 * @param props.onComplete - 完成引导配置的回调函数
 * @param props.onBackToWelcome - 返回欢迎页的回调函数
 * @param props.onSkip - 跳过设置的回调函数
 * @returns Setup 包装器组件
 */
function SetupWrapper({
  onComplete,
  onBackToWelcome,
  onSkip,
}: SetupWrapperProps) {
  const setupComplete = useSettingsStore((state) => state.setupComplete);

  /* 使用 ref 跟踪初始状态，避免在已完成后立即触发 */
  const initialSetupComplete = useRef(setupComplete);

  /* 监听 setupComplete 状态从 false 变为 true 时关闭引导页 */
  useEffect(() => {
    /* 只有当状态从 false 变为 true 时才触发完成回调 */
    if (setupComplete && !initialSetupComplete.current) {
      onComplete();
    }
  }, [setupComplete, onComplete]);

  return <Setup onBackToWelcome={onBackToWelcome} onSkip={onSkip} />;
}

/**
 * OpenClaw 页面组件
 */
export const OpenClawPage = () => {
  return (
    <OpenClawThemeProvider>
      <WelcomeGuideProvider>
        <OpenClawContent />
      </WelcomeGuideProvider>
    </OpenClawThemeProvider>
  );
};

/* 包装器样式 */
const Wrapper = styled.div`
  background: hsl(var(--card));
  display: flex;
  flex-direction: row;
  border-radius: 12px;
`;

/* 引导页覆盖层样式 */
const GuideOverlay = styled.div`
  position: absolute;
  top: 0;
  left: 0;
  right: 0;
  bottom: 0;
  z-index: 1000;
  background: hsl(var(--card));
`;
