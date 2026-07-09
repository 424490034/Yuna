/**
 * Setup Wizard Page
 * First-time setup experience for new users
 */
import { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  CheckOutlined,
  DownOutlined,
  LeftOutlined,
  RightOutlined,
  LoadingOutlined,
  ExclamationCircleOutlined,
  EyeOutlined,
  EyeInvisibleOutlined,
  ReloadOutlined,
  CheckCircleOutlined,
  CloseCircleOutlined,
  ExportOutlined,
  CopyOutlined,
} from '@ant-design/icons';
import { TitleBar } from '../../components/layout/TitleBar';
import { Button } from '../../components/ui/button';
import { Input } from '../../components/ui/input';
import {
  Tooltip,
  TooltipTrigger,
  TooltipContent,
} from '../../components/ui/tooltip';
import { Label } from '../../components/ui/label';
import { cn } from '../../lib/utils';
import { useGatewayStore } from '../../stores/gateway';
import { useGatewayStart } from '../../apis/gateway';
import { useSettingsStore } from '../../stores/settings';
import { useMessage } from '../../../../hooks/useMessage';
import { useSettingsEdit } from '../../apis/settings';
import { invokeIpc } from '../../lib/api-client';
import { subscribeHostEvent } from '../../lib/host-events';
import { useLogsQuery, useLogsDir } from '../../apis/settings';
import {
  useProviderOAuth,
  useProviderDetail,
  useProviderUpsert,
  useProviderSetDefault,
} from '../../apis/provider';

interface SetupStep {
  id: string;
  title: string;
  description: string;
}

const STEP = {
  WELCOME: 0,
  RUNTIME: 1,
  PROVIDER: 2,
  INSTALLING: 3,
  COMPLETE: 4,
} as const;

const getSteps = (): SetupStep[] => [
  {
    id: 'welcome',
    title: '欢迎',
    description: '开始设置 OpenClaw',
  },
  {
    id: 'runtime',
    title: '运行环境',
    description: '检查运行环境',
  },
  {
    id: 'provider',
    title: 'AI 提供商',
    description: '配置 AI 提供商',
  },
  {
    id: 'installing',
    title: '安装',
    description: '安装默认技能',
  },
  {
    id: 'complete',
    title: '完成',
    description: '设置完成',
  },
];

// Default skills to auto-install (no additional API keys required)
interface DefaultSkill {
  id: string;
  name: string;
  description: string;
}

const getDefaultSkills = (): DefaultSkill[] => [
  { id: 'opencode', name: '代码助手', description: '代码分析和编辑能力' },
  { id: 'python-env', name: 'Python 环境', description: 'Python 代码执行环境' },
  { id: 'code-assist', name: '代码辅助', description: '代码补全和重构' },
  { id: 'file-tools', name: '文件工具', description: '文件系统操作' },
  { id: 'terminal', name: '终端', description: '终端命令执行' },
];

import {
  SETUP_PROVIDERS,
  type ProviderAccount,
  type ProviderType,
  type ProviderTypeInfo,
  getProviderDocsUrl,
  getProviderIconUrl,
  resolveProviderApiKeyForSave,
  resolveProviderModelForSave,
  shouldInvertInDark,
  shouldShowProviderModelId,
} from '../../lib/providers';
import {
  buildProviderAccountId,
  hasConfiguredCredentials,
  pickPreferredAccount,
} from '../../lib/provider-accounts';
import { useProviderSnapshot } from '../../hooks/useProviderSnapshot';
import yuanxIcon from '../../assets/logo.svg';

// Use the shared provider registry for setup providers
const providers = SETUP_PROVIDERS;

function getProtocolBaseUrlPlaceholder(
  apiProtocol: ProviderAccount['apiProtocol'],
): string {
  if (apiProtocol === 'anthropic-messages') {
    return 'https://api.example.com/anthropic';
  }
  return 'https://api.example.com/v1';
}

// NOTE: Channel types moved to Settings > Channels page
// NOTE: Skill bundles moved to Settings > Skills page - auto-install essential skills during setup

/**
 * Setup 组件 Props 接口
 */
interface SetupProps {
  /* 起始步骤，默认为 RUNTIME（跳过内部欢迎页） */
  startStep?: number;
  /* 返回到欢迎页的回调函数 */
  onBackToWelcome?: () => void;
  /* 跳过设置的回调函数 */
  onSkip?: () => void;
}

export function Setup({
  startStep = STEP.RUNTIME,
  onBackToWelcome,
  onSkip,
}: SetupProps) {
  const { success, error: _error } = useMessage();
  const [currentStep, setCurrentStep] = useState<number>(startStep);

  // Setup state
  const [selectedProvider, setSelectedProvider] = useState<string | null>(null);
  const [providerConfigured, setProviderConfigured] = useState(false);
  const [apiKey, setApiKey] = useState('');
  // Installation state for the Installing step
  const [installedSkills, setInstalledSkills] = useState<string[]>([]);
  // Runtime check status
  const [runtimeChecksPassed, setRuntimeChecksPassed] = useState(false);

  const steps = getSteps();
  const safeStepIndex = Number.isInteger(currentStep)
    ? Math.min(Math.max(currentStep, STEP.WELCOME), steps.length - 1)
    : startStep;
  const step = steps[safeStepIndex] ?? steps[startStep];
  /* 判断是否为第一个步骤（基于起始步骤） */
  const isFirstStep = safeStepIndex === startStep;
  const isLastStep = safeStepIndex === steps.length - 1;

  const markSetupComplete = useSettingsStore(
    (state) => state.markSetupComplete,
  );

  /* 设置编辑 hook */
  const [, settingsEditFetch] = useSettingsEdit();

  // Derive canProceed based on current step - computed directly to avoid useEffect
  const canProceed = useMemo(() => {
    switch (safeStepIndex) {
      case STEP.WELCOME:
        return true;
      case STEP.RUNTIME:
        return runtimeChecksPassed;
      case STEP.PROVIDER:
        return providerConfigured;
      case STEP.INSTALLING:
        return false; // Cannot manually proceed, auto-proceeds when done
      case STEP.COMPLETE:
        return true;
      default:
        return true;
    }
  }, [safeStepIndex, providerConfigured, runtimeChecksPassed]);

  const handleNext = async () => {
    if (isLastStep) {
      /* 完成设置，关闭引导页 */
      markSetupComplete();
      settingsEditFetch({ data: { setupComplete: true } }).catch(() => {});
      success('设置完成');
      if (onSkip) {
        onSkip();
      }
    } else {
      setCurrentStep((i) => i + 1);
    }
  };

  const handleBack = () => {
    /* 如果在第一个步骤，返回到欢迎页 */
    if (isFirstStep && onBackToWelcome) {
      onBackToWelcome();
    } else {
      setCurrentStep((i) => Math.max(i - 1, 0));
    }
  };

  // Auto-proceed when installation is complete
  const handleInstallationComplete = useCallback((skills: string[]) => {
    setInstalledSkills(skills);
    // Auto-proceed to next step after a short delay
    setTimeout(() => {
      setCurrentStep((i) => i + 1);
    }, 1000);
  }, []);

  return (
    <div className="flex h-screen flex-col overflow-hidden bg-background text-foreground">
      <TitleBar />
      <div className="flex-1 overflow-auto">
        {/* Progress Indicator */}
        <div className="flex justify-center pt-8">
          <div className="flex items-center gap-2">
            {steps.map((s, i) => (
              <div key={s.id} className="flex items-center">
                <div
                  className={cn(
                    'flex h-8 w-8 items-center justify-center rounded-full border-2 transition-colors',
                    i < safeStepIndex
                      ? 'border-primary bg-primary/10 text-primary'
                      : i === safeStepIndex
                        ? 'border-primary bg-primary/20 text-primary font-semibold'
                        : 'border-muted-foreground/50 text-muted-foreground',
                  )}
                >
                  {i < safeStepIndex ? (
                    <CheckOutlined style={{ fontSize: 16 }} />
                  ) : (
                    <span className="text-sm">{i + 1}</span>
                  )}
                </div>
                {i < steps.length - 1 && (
                  <div
                    className={cn(
                      'h-0.5 w-8 transition-colors',
                      'bg-muted-foreground/30',
                    )}
                  />
                )}
              </div>
            ))}
          </div>
        </div>

        {/* Step Content */}
        <AnimatePresence mode="wait">
          <motion.div
            key={step.id}
            initial={{ opacity: 0, x: 20 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: -20 }}
            className="mx-auto max-w-2xl p-8"
          >
            <div className="text-center mb-8">
              <h1 className="text-3xl font-bold mb-2">{step.title}</h1>
              <p className="text-muted-foreground">{step.description}</p>
            </div>

            {/* Step-specific content */}
            <div className="rounded-xl bg-card text-card-foreground border shadow-sm p-8 mb-8">
              {safeStepIndex === STEP.WELCOME && <WelcomeContent />}
              {safeStepIndex === STEP.RUNTIME && (
                <RuntimeContent onStatusChange={setRuntimeChecksPassed} />
              )}
              {safeStepIndex === STEP.PROVIDER && (
                <ProviderContent
                  providers={providers}
                  selectedProvider={selectedProvider}
                  onSelectProvider={setSelectedProvider}
                  apiKey={apiKey}
                  onApiKeyChange={setApiKey}
                  onConfiguredChange={setProviderConfigured}
                />
              )}
              {safeStepIndex === STEP.INSTALLING && (
                <InstallingContent
                  skills={getDefaultSkills()}
                  onComplete={handleInstallationComplete}
                  onSkip={() => setCurrentStep((i) => i + 1)}
                />
              )}
              {safeStepIndex === STEP.COMPLETE && (
                <CompleteContent
                  selectedProvider={selectedProvider}
                  installedSkills={installedSkills}
                />
              )}
            </div>

            {/* Navigation - hidden during installation step */}
            {safeStepIndex !== STEP.INSTALLING && (
              <div className="flex justify-between">
                <div>
                  {!isFirstStep && (
                    <Button variant="ghost" onClick={handleBack}>
                      <LeftOutlined style={{ fontSize: 16, marginRight: 8 }} />
                      返回
                    </Button>
                  )}
                </div>
                <div className="flex gap-2">
                  {!isLastStep && safeStepIndex !== STEP.RUNTIME && (
                    <Button variant="ghost" onClick={handleNext}>
                      跳过此步
                    </Button>
                  )}
                  <Button onClick={handleNext} disabled={!canProceed}>
                    {isLastStep ? (
                      '开始使用'
                    ) : (
                      <>
                        下一步
                        <RightOutlined
                          style={{ fontSize: 16, marginLeft: 8 }}
                        />
                      </>
                    )}
                  </Button>
                </div>
              </div>
            )}
          </motion.div>
        </AnimatePresence>
      </div>
    </div>
  );
}

// ==================== Step Content Components ====================

function WelcomeContent() {
  return (
    <div className="text-center space-y-4">
      <div className="mb-4 flex justify-center">
        <img src={yuanxIcon} alt="YuanX" className="h-16 w-16" />
      </div>
      <h2 className="text-xl font-semibold">欢迎使用 OpenClaw</h2>
      <p className="text-muted-foreground">让我们开始设置您的 AI 助手</p>

      <ul className="text-left space-y-2 text-muted-foreground pt-2">
        <li className="flex items-center gap-2">
          <CheckCircleOutlined
            style={{ fontSize: 20 }}
            className="text-green-400"
          />
          无需命令行操作
        </li>
        <li className="flex items-center gap-2">
          <CheckCircleOutlined
            style={{ fontSize: 20 }}
            className="text-green-400"
          />
          现代化用户界面
        </li>
        <li className="flex items-center gap-2">
          <CheckCircleOutlined
            style={{ fontSize: 20 }}
            className="text-green-400"
          />
          内置常用技能包
        </li>
        <li className="flex items-center gap-2">
          <CheckCircleOutlined
            style={{ fontSize: 20 }}
            className="text-green-400"
          />
          跨平台支持
        </li>
      </ul>
    </div>
  );
}

interface RuntimeContentProps {
  onStatusChange: (canProceed: boolean) => void;
}

function RuntimeContent({ onStatusChange }: RuntimeContentProps) {
  const gatewayStatus = useGatewayStore((state) => state.status);
  const setGatewayStatus = useGatewayStore((state) => state.setStatus);
  const setGatewayLastError = useGatewayStore((state) => state.setLastError);
  const [, gatewayStartFetch] = useGatewayStart();
  /* 日志查询 hook */
  const [, logsQueryFetch] = useLogsQuery();
  /* 日志目录 hook */
  const [, logsDirFetch] = useLogsDir();

  const [checks, setChecks] = useState({
    nodejs: {
      status: 'checking' as 'checking' | 'success' | 'error',
      message: '',
    },
    openclaw: {
      status: 'checking' as 'checking' | 'success' | 'error',
      message: '',
    },
    gateway: {
      status: 'checking' as 'checking' | 'success' | 'error',
      message: '',
    },
  });
  const [showLogs, setShowLogs] = useState(false);
  const [logContent, setLogContent] = useState('');
  const [openclawDir, setOpenclawDir] = useState('');
  const gatewayTimeoutRef = useRef<NodeJS.Timeout | null>(null);

  const runChecks = useCallback(async () => {
    // Reset checks
    setChecks({
      nodejs: { status: 'checking', message: '' },
      openclaw: { status: 'checking', message: '' },
      gateway: { status: 'checking', message: '' },
    });

    // Check Node.js — always available in Electron
    setChecks((prev) => ({
      ...prev,
      nodejs: { status: 'success', message: '已就绪' },
    }));

    // Check OpenClaw package status
    try {
      const openclawStatus = (await invokeIpc('openclaw:status')) as {
        packageExists: boolean;
        isBuilt: boolean;
        dir: string;
        version?: string;
      };

      setOpenclawDir(openclawStatus.dir);

      if (!openclawStatus.packageExists) {
        setChecks((prev) => ({
          ...prev,
          openclaw: {
            status: 'error',
            message: `OpenClaw package not found at: ${openclawStatus.dir}`,
          },
        }));
      } else if (!openclawStatus.isBuilt) {
        setChecks((prev) => ({
          ...prev,
          openclaw: {
            status: 'error',
            message: 'OpenClaw package found but dist is missing',
          },
        }));
      } else {
        const versionLabel = openclawStatus.version
          ? ` v${openclawStatus.version}`
          : '';
        setChecks((prev) => ({
          ...prev,
          openclaw: {
            status: 'success',
            message: `OpenClaw package ready${versionLabel}`,
          },
        }));
      }
    } catch (error) {
      setChecks((prev) => ({
        ...prev,
        openclaw: { status: 'error', message: `Check failed: ${error}` },
      }));
    }

    // Check Gateway — read directly from store to avoid stale closure
    // Don't immediately report error; gateway may still be initializing
    const currentGateway = useGatewayStore.getState().status;
    if (currentGateway.state === 'running') {
      setChecks((prev) => ({
        ...prev,
        gateway: {
          status: 'success',
          message: `Running on port ${currentGateway.port}`,
        },
      }));
    } else if (currentGateway.state === 'error') {
      setChecks((prev) => ({
        ...prev,
        gateway: {
          status: 'error',
          message: currentGateway.error || '启动失败',
        },
      }));
    } else {
      // Gateway is 'stopped', 'starting', or 'reconnecting'
      // Keep as 'checking' — the dedicated useEffect will update when status changes
      setChecks((prev) => ({
        ...prev,
        gateway: {
          status: 'checking',
          message:
            currentGateway.state === 'starting'
              ? '正在检查...'
              : 'Waiting for gateway...',
        },
      }));
    }
  }, []);

  useEffect(() => {
    runChecks();
  }, [runChecks]);

  // Update canProceed when gateway status changes
  useEffect(() => {
    const allPassed =
      checks.nodejs.status === 'success' &&
      checks.openclaw.status === 'success' &&
      (checks.gateway.status === 'success' ||
        gatewayStatus.state === 'running');
    onStatusChange(allPassed);
  }, [checks, gatewayStatus, onStatusChange]);

  // Update gateway check when gateway status changes
  useEffect(() => {
    if (gatewayStatus.state === 'running') {
      setChecks((prev) => ({
        ...prev,
        gateway: {
          status: 'success',
          message: `网关运行中，端口 ${gatewayStatus.port}`,
        },
      }));
    } else if (gatewayStatus.state === 'error') {
      setChecks((prev) => ({
        ...prev,
        gateway: {
          status: 'error',
          message: gatewayStatus.error || '启动失败',
        },
      }));
    } else if (
      gatewayStatus.state === 'starting' ||
      gatewayStatus.state === 'reconnecting'
    ) {
      setChecks((prev) => ({
        ...prev,
        gateway: { status: 'checking', message: '正在启动...' },
      }));
    }
    // 'stopped' state: keep current check status (likely 'checking') to allow startup time
  }, [gatewayStatus]);

  // Gateway startup timeout — show error only after giving enough time to initialize
  useEffect(() => {
    if (gatewayTimeoutRef.current) {
      clearTimeout(gatewayTimeoutRef.current);
      gatewayTimeoutRef.current = null;
    }

    // If gateway is already in a terminal state, no timeout needed
    if (gatewayStatus.state === 'running' || gatewayStatus.state === 'error') {
      return;
    }

    // Set timeout for non-terminal states (stopped, starting, reconnecting)
    gatewayTimeoutRef.current = setTimeout(() => {
      setChecks((prev) => {
        if (prev.gateway.status === 'checking') {
          return {
            ...prev,
            gateway: { status: 'error', message: 'Gateway startup timed out' },
          };
        }
        return prev;
      });
    }, 600 * 1000); // 600 seconds — enough for gateway to fully initialize

    return () => {
      if (gatewayTimeoutRef.current) {
        clearTimeout(gatewayTimeoutRef.current);
        gatewayTimeoutRef.current = null;
      }
    };
  }, [gatewayStatus.state]);

  const handleStartGateway = async () => {
    setChecks((prev) => ({
      ...prev,
      gateway: { status: 'checking', message: 'Starting...' },
    }));
    try {
      const result = await gatewayStartFetch();
      if (result.data && !result.data.success) {
        setGatewayStatus({ ...gatewayStatus, state: 'error', error: result.data.error });
        setGatewayLastError(result.data.error || 'Failed to start Gateway');
      } else {
        setGatewayStatus({ ...gatewayStatus, state: 'starting' });
      }
    } catch (error) {
      setGatewayStatus({ ...gatewayStatus, state: 'error', error: String(error) });
      setGatewayLastError(String(error));
    }
  };

  const handleShowLogs = async () => {
    try {
      /* 查询日志内容 */
      const logsResp = await logsQueryFetch();
      setLogContent(logsResp.data?.content || '');
      setShowLogs(true);
    } catch {
      setLogContent('(Failed to load logs)');
      setShowLogs(true);
    }
  };

  const handleOpenLogDir = async () => {
    try {
      /* 获取日志目录 */
      const dirResp = await logsDirFetch();
      const logDir = dirResp.data?.dir;
      if (logDir) {
        await invokeIpc('shell:showItemInFolder', logDir);
      }
    } catch {
      // ignore
    }
  };

  const ERROR_TRUNCATE_LEN = 30;

  const renderStatus = (
    status: 'checking' | 'success' | 'error',
    message: string,
  ) => {
    if (status === 'checking') {
      return (
        <span className="flex items-center gap-2 text-yellow-400 whitespace-nowrap">
          <LoadingOutlined
            style={{ fontSize: 20 }}
            className="flex-shrink-0 animate-spin"
          />
          {message || 'Checking...'}
        </span>
      );
    }
    if (status === 'success') {
      return (
        <span className="flex items-center gap-2 text-green-400 whitespace-nowrap">
          <CheckCircleOutlined
            style={{ fontSize: 20 }}
            className="flex-shrink-0"
          />
          {message}
        </span>
      );
    }

    const isLong = message.length > ERROR_TRUNCATE_LEN;
    const displayMsg = isLong ? message.slice(0, ERROR_TRUNCATE_LEN) : message;

    return (
      <span className="flex items-center gap-2 text-red-400 whitespace-nowrap">
        <CloseCircleOutlined
          style={{ fontSize: 20 }}
          className="flex-shrink-0"
        />
        <span>{displayMsg}</span>
        {isLong && (
          <Tooltip>
            <TooltipTrigger asChild>
              <span className="cursor-pointer text-red-300 hover:text-red-200 font-medium">
                ...
              </span>
            </TooltipTrigger>
            <TooltipContent
              side="top"
              className="max-w-sm whitespace-normal break-words text-xs"
            >
              {message}
            </TooltipContent>
          </Tooltip>
        )}
      </span>
    );
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between mb-4">
        <h2 className="text-xl font-semibold">运行环境检查</h2>
        <div className="flex gap-2">
          <Button variant="ghost" size="sm" onClick={handleShowLogs}>
            查看日志
          </Button>
          <Button variant="ghost" size="sm" onClick={runChecks}>
            <ReloadOutlined style={{ fontSize: 16, marginRight: 8 }} />
            重新检查
          </Button>
        </div>
      </div>
      <div className="space-y-3">
        <div className="grid grid-cols-[1fr_auto] items-center gap-4 p-3 rounded-lg bg-muted/50">
          <span className="text-left">Node.js</span>
          <div className="flex justify-end">
            {renderStatus(checks.nodejs.status, checks.nodejs.message)}
          </div>
        </div>
        <div className="grid grid-cols-[1fr_auto] items-center gap-4 p-3 rounded-lg bg-muted/50">
          <div className="text-left min-w-0">
            <span>OpenClaw</span>
            {openclawDir && (
              <p className="text-xs text-muted-foreground mt-0.5 font-mono break-all">
                {openclawDir}
              </p>
            )}
          </div>
          <div className="flex justify-end self-start mt-0.5">
            {renderStatus(checks.openclaw.status, checks.openclaw.message)}
          </div>
        </div>
        <div className="grid grid-cols-[1fr_auto] items-center gap-4 p-3 rounded-lg bg-muted/50">
          <div className="flex items-center gap-2 text-left">
            <span>网关</span>
            {checks.gateway.status === 'error' && (
              <Button variant="outline" size="sm" onClick={handleStartGateway}>
                启动网关
              </Button>
            )}
          </div>
          <div className="flex justify-end">
            {renderStatus(checks.gateway.status, checks.gateway.message)}
          </div>
        </div>
      </div>

      {(checks.nodejs.status === 'error' ||
        checks.openclaw.status === 'error') && (
        <div className="mt-4 p-4 rounded-lg bg-red-900/20 border border-red-500/20">
          <div className="flex items-start gap-2">
            <ExclamationCircleOutlined
              style={{ fontSize: 20 }}
              className="text-red-400 mt-0.5"
            />
            <div>
              <p className="font-medium text-red-400">环境检查失败</p>
              <p className="text-sm text-muted-foreground mt-1">
                请确保 OpenClaw 已正确安装。您可以查看日志获取更多信息。
              </p>
            </div>
          </div>
        </div>
      )}

      {/* Log viewer panel */}
      {showLogs && (
        <div className="mt-4 p-4 rounded-lg bg-card/80 border border-border">
          <div className="flex items-center justify-between mb-2">
            <p className="font-medium text-foreground text-sm">日志</p>
            <div className="flex gap-2">
              <Button
                variant="ghost"
                size="sm"
                className="h-7 text-xs"
                onClick={handleOpenLogDir}
              >
                <ExportOutlined style={{ fontSize: 12, marginRight: 4 }} />
                打开文件夹
              </Button>
              <Button
                variant="ghost"
                size="sm"
                className="h-7 text-xs"
                onClick={() => setShowLogs(false)}
              >
                关闭
              </Button>
            </div>
          </div>
          <pre className="text-xs text-foreground bg-muted/50 p-3 rounded max-h-60 overflow-auto whitespace-pre-wrap font-mono">
            {logContent || '暂无日志'}
          </pre>
        </div>
      )}
    </div>
  );
}

interface ProviderContentProps {
  providers: ProviderTypeInfo[];
  selectedProvider: string | null;
  onSelectProvider: (id: string | null) => void;
  apiKey: string;
  onApiKeyChange: (key: string) => void;
  onConfiguredChange: (configured: boolean) => void;
}

function ProviderContent({
  providers,
  selectedProvider,
  onSelectProvider,
  apiKey,
  onApiKeyChange,
  onConfiguredChange,
}: ProviderContentProps) {
  const { success, error } = useMessage();
  const devModeUnlocked = useSettingsStore((state) => state.devModeUnlocked);
  /* Provider 快照 hook */
  const { refreshSnapshot: fetchProviderSnapshot } = useProviderSnapshot();
  /* fetchProviderSnapshot 的 ref（避免 useEffect 依赖 useCallback 函数） */
  const fetchProviderSnapshotRef = useRef(fetchProviderSnapshot);
  fetchProviderSnapshotRef.current = fetchProviderSnapshot;
  /* props 函数 ref（避免 useEffect 依赖不稳定的 props 函数） */
  const onConfiguredChangeRef = useRef(onConfiguredChange);
  onConfiguredChangeRef.current = onConfiguredChange;
  const onApiKeyChangeRef = useRef(onApiKeyChange);
  onApiKeyChangeRef.current = onApiKeyChange;
  const onSelectProviderRef = useRef(onSelectProvider);
  onSelectProviderRef.current = onSelectProvider;
  /* OAuth 操作 hook */
  const [, oauthFetch] = useProviderOAuth();
  /* Provider 详情查询 hook */
  const [, providerDetailFetch] = useProviderDetail();
  /* Provider 详情 fetch ref（避免 useEffect 依赖） */
  const providerDetailFetchRef = useRef(providerDetailFetch);
  providerDetailFetchRef.current = providerDetailFetch;
  /* Provider 账户保存 hook（使用 upsert 端点，支持创建和更新） */
  const [, upsertFetch] = useProviderUpsert();
  /* Provider upsert fetch ref（避免 useEffect 依赖） */
  const upsertFetchRef = useRef(upsertFetch);
  upsertFetchRef.current = upsertFetch;
  /* 设置默认 Provider hook */
  const [, setDefaultFetch] = useProviderSetDefault();
  /* 设置默认 Provider fetch ref（避免 useEffect 依赖） */
  const setDefaultFetchRef = useRef(setDefaultFetch);
  setDefaultFetchRef.current = setDefaultFetch;
  /* OAuth 成功回调中的 success ref */
  const successRef = useRef(success);
  successRef.current = success;
  const [showKey, setShowKey] = useState(false);
  const [validating, setValidating] = useState(false);
  const [keyValid, setKeyValid] = useState<boolean | null>(null);
  const [selectedAccountId, setSelectedAccountId] = useState<string | null>(
    null,
  );
  const [baseUrl, setBaseUrl] = useState('');
  const [modelId, setModelId] = useState('');
  const [apiProtocol, setApiProtocol] =
    useState<ProviderAccount['apiProtocol']>('openai-completions');
  const [providerMenuOpen, setProviderMenuOpen] = useState(false);
  const providerMenuRef = useRef<HTMLDivElement | null>(null);

  const [authMode, setAuthMode] = useState<'oauth' | 'apikey'>('oauth');
  const [arkMode, setArkMode] = useState<'apikey' | 'codeplan'>('apikey');

  // OAuth Flow State
  const [oauthFlowing, setOauthFlowing] = useState(false);
  const [oauthData, setOauthData] = useState<
    | {
        mode: 'device';
        verificationUri: string;
        userCode: string;
        expiresIn: number;
      }
    | {
        mode: 'manual';
        authorizationUrl: string;
        message?: string;
      }
    | null
  >(null);
  const [manualCodeInput, setManualCodeInput] = useState('');
  const [oauthError, setOauthError] = useState<string | null>(null);
  const pendingOAuthRef = useRef<{ accountId: string; label: string } | null>(
    null,
  );

  // Manage OAuth events
  useEffect(() => {
    const handleCode = (data: unknown) => {
      const payload = data as Record<string, unknown>;
      if (payload?.mode === 'manual') {
        setOauthData({
          mode: 'manual',
          authorizationUrl: String(payload.authorizationUrl || ''),
          message:
            typeof payload.message === 'string' ? payload.message : undefined,
        });
      } else {
        setOauthData({
          mode: 'device',
          verificationUri: String(payload.verificationUri || ''),
          userCode: String(payload.userCode || ''),
          expiresIn: Number(payload.expiresIn || 300),
        });
      }
      setOauthError(null);
    };

    const handleSuccess = async (data: unknown) => {
      setOauthFlowing(false);
      setOauthData(null);
      setManualCodeInput('');
      setKeyValid(true);

      const payload = (data as { accountId?: string } | undefined) || undefined;
      const accountId =
        payload?.accountId || pendingOAuthRef.current?.accountId;

      if (accountId) {
        try {
          /* 设置默认提供商账户 */
          await setDefaultFetchRef.current({ data: { accountId } });
          setSelectedAccountId(accountId);
        } catch (error) {
          console.error('Failed to set default provider account:', error);
        }
      }

      pendingOAuthRef.current = null;
      onConfiguredChangeRef.current(true);
      successRef.current('验证成功');
    };

    const handleError = (data: unknown) => {
      setOauthError((data as { message: string }).message);
      setOauthData(null);
      pendingOAuthRef.current = null;
    };

    const offCode = subscribeHostEvent('oauth:code', handleCode);
    const offSuccess = subscribeHostEvent('oauth:success', handleSuccess);
    const offError = subscribeHostEvent('oauth:error', handleError);

    return () => {
      offCode();
      offSuccess();
      offError();
    };
  }, []);

  const handleStartOAuth = async () => {
    if (!selectedProvider) return;

    try {
      const snapshot = await fetchProviderSnapshot();
      const existingVendorIds = new Set(
        snapshot.accounts.map((account) => account.vendorId),
      );
      if (
        selectedProvider === 'minimax-portal' &&
        existingVendorIds.has('minimax-portal-cn')
      ) {
        error('MiniMax 冲突：已存在国际版配置');
        return;
      }
      if (
        selectedProvider === 'minimax-portal-cn' &&
        existingVendorIds.has('minimax-portal')
      ) {
        error('MiniMax 冲突：已存在国内版配置');
        return;
      }
    } catch {
      // ignore check failure
    }

    setOauthFlowing(true);
    setOauthData(null);
    setManualCodeInput('');
    setOauthError(null);

    try {
      const snapshot = await fetchProviderSnapshot();
      const accountId = buildProviderAccountId(
        selectedProvider as ProviderType,
        selectedAccountId,
        snapshot.vendors,
      );
      const label = selectedProviderData?.name || selectedProvider;
      pendingOAuthRef.current = { accountId, label };
      /* 启动 OAuth 授权 */
      await oauthFetch({ data: { action: 'start', provider: selectedProvider, accountId, label } });
    } catch (e) {
      setOauthError(String(e));
      setOauthFlowing(false);
      pendingOAuthRef.current = null;
    }
  };

  const handleCancelOAuth = async () => {
    setOauthFlowing(false);
    setOauthData(null);
    setManualCodeInput('');
    setOauthError(null);
    pendingOAuthRef.current = null;
    /* 取消 OAuth 授权 */
    await oauthFetch({ data: { action: 'cancel' } });
  };

  const handleSubmitManualOAuthCode = async () => {
    const value = manualCodeInput.trim();
    if (!value) return;
    try {
      /* 提交手动 OAuth 授权码 */
      await oauthFetch({ data: { action: 'submit', code: value } });
      setOauthError(null);
    } catch (error) {
      setOauthError(String(error));
    }
  };

  // On mount, try to restore previously configured provider
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const snapshot = await fetchProviderSnapshotRef.current();
        const statusMap = new Map(
          snapshot.statuses.map((status) => [status.id, status]),
        );
        const setupProviderTypes = new Set<string>(providers.map((p) => p.id));
        const setupCandidates = snapshot.accounts.filter((account) =>
          setupProviderTypes.has(account.vendorId),
        );
        const preferred =
          (snapshot.defaultAccountId &&
            setupCandidates.find(
              (account) => account.id === snapshot.defaultAccountId,
            )) ||
          setupCandidates.find((account) =>
            hasConfiguredCredentials(account, statusMap.get(account.id)),
          ) ||
          setupCandidates[0];
        if (preferred && !cancelled) {
          onSelectProviderRef.current(preferred.vendorId);
          setSelectedAccountId(preferred.id);
          const typeInfo = providers.find((p) => p.id === preferred.vendorId);
          const requiresKey = typeInfo?.requiresApiKey ?? false;
          onConfiguredChangeRef.current(
            !requiresKey ||
              hasConfiguredCredentials(preferred, statusMap.get(preferred.id)),
          );
          /* 获取已存储的 API Key */
          const keyResp = await providerDetailFetchRef.current({ data: { providerId: preferred.id, action: 'getApiKey' } });
          const storedKey = keyResp.data?.apiKey;
          onApiKeyChangeRef.current(storedKey || '');
        } else if (!cancelled) {
          onConfiguredChangeRef.current(false);
          onApiKeyChangeRef.current('');
        }
      } catch (error) {
        if (!cancelled) {
          console.error('Failed to load provider list:', error);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [providers]);

  // When provider changes, load stored key + reset base URL
  useEffect(() => {
    let cancelled = false;
    (async () => {
      if (!selectedProvider) return;
      setApiProtocol('openai-completions');
      try {
        const snapshot = await fetchProviderSnapshotRef.current();
        const statusMap = new Map(
          snapshot.statuses.map((status) => [status.id, status]),
        );
        const preferredAccount = pickPreferredAccount(
          snapshot.accounts,
          snapshot.defaultAccountId,
          selectedProvider,
          statusMap,
        );
        const accountIdForLoad = preferredAccount?.id || selectedProvider;
        setSelectedAccountId(preferredAccount?.id || null);

        /* 获取已保存的提供商配置 */
        const savedResp = await providerDetailFetchRef.current({
          data: {
            providerId: accountIdForLoad,
          },
        });
        const savedProvider = savedResp.data;
        /* 获取已存储的 API Key */
        const keyResp = await providerDetailFetchRef.current({
          data: { providerId: accountIdForLoad, action: 'getApiKey' },
        });
        const storedKey = keyResp.data?.apiKey;
        if (!cancelled) {
          onApiKeyChangeRef.current(storedKey || '');

          const info = providers.find((p) => p.id === selectedProvider);
          const nextBaseUrl =
            savedProvider?.baseUrl || info?.defaultBaseUrl || '';
          const nextModelId =
            savedProvider?.model || info?.defaultModelId || '';
          setBaseUrl(nextBaseUrl);
          setModelId(nextModelId);
          setApiProtocol(savedProvider?.apiProtocol || 'openai-completions');
          if (
            selectedProvider === 'ark' &&
            info?.codePlanPresetBaseUrl &&
            info?.codePlanPresetModelId &&
            nextBaseUrl.trim() === info.codePlanPresetBaseUrl &&
            nextModelId.trim() === info.codePlanPresetModelId
          ) {
            setArkMode('codeplan');
          } else {
            setArkMode('apikey');
          }
        }
      } catch (error) {
        if (!cancelled) {
          console.error('Failed to load provider key:', error);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [selectedProvider, providers]);

  useEffect(() => {
    if (!providerMenuOpen) return;

    const handlePointerDown = (event: MouseEvent) => {
      if (
        providerMenuRef.current &&
        !providerMenuRef.current.contains(event.target as Node)
      ) {
        setProviderMenuOpen(false);
      }
    };

    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setProviderMenuOpen(false);
      }
    };

    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleEscape);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleEscape);
    };
  }, [providerMenuOpen]);

  const selectedProviderData = providers.find((p) => p.id === selectedProvider);
  const providerDocsUrl = getProviderDocsUrl(selectedProviderData, 'zh');
  const effectiveProviderDocsUrl =
    selectedProvider === 'ark' && arkMode === 'codeplan'
      ? selectedProviderData?.codePlanDocsUrl || providerDocsUrl
      : providerDocsUrl;
  const selectedProviderIconUrl = selectedProviderData
    ? getProviderIconUrl(selectedProviderData.id)
    : undefined;
  const showBaseUrlField = selectedProviderData?.showBaseUrl ?? false;
  const showModelIdField = shouldShowProviderModelId(
    selectedProviderData,
    devModeUnlocked,
  );
  const codePlanPreset =
    selectedProviderData?.codePlanPresetBaseUrl &&
    selectedProviderData?.codePlanPresetModelId
      ? {
          baseUrl: selectedProviderData.codePlanPresetBaseUrl,
          modelId: selectedProviderData.codePlanPresetModelId,
        }
      : null;
  const requiresKey = selectedProviderData?.requiresApiKey ?? false;
  const isOAuth = selectedProviderData?.isOAuth ?? false;
  const supportsApiKey = selectedProviderData?.supportsApiKey ?? false;
  const useOAuthFlow = isOAuth && (!supportsApiKey || authMode === 'oauth');

  const handleValidateAndSave = async () => {
    if (!selectedProvider) return;

    try {
      const snapshot = await fetchProviderSnapshot();
      const existingVendorIds = new Set(
        snapshot.accounts.map((account) => account.vendorId),
      );
      if (
        selectedProvider === 'minimax-portal' &&
        existingVendorIds.has('minimax-portal-cn')
      ) {
        error('MiniMax 冲突：已存在国际版配置');
        return;
      }
      if (
        selectedProvider === 'minimax-portal-cn' &&
        existingVendorIds.has('minimax-portal')
      ) {
        error('MiniMax 冲突：已存在国内版配置');
        return;
      }
    } catch {
      // ignore check failure
    }

    setValidating(true);
    setKeyValid(null);

    try {
      // Validate key if the provider requires one and a key was entered
      const isApiKeyRequired =
        requiresKey || (supportsApiKey && authMode === 'apikey');
      if (isApiKeyRequired && apiKey) {
        const result = (await invokeIpc(
          'provider:validateKey',
          selectedAccountId || selectedProvider,
          apiKey,
          {
            baseUrl: baseUrl.trim() || undefined,
            apiProtocol:
              selectedProvider === 'custom' || selectedProvider === 'ollama'
                ? apiProtocol
                : undefined,
          },
        )) as { valid: boolean; error?: string };

        setKeyValid(result.valid);

        if (!result.valid) {
          error(result.error || '验证失败');
          setValidating(false);
          return;
        }
      } else {
        setKeyValid(true);
      }

      const effectiveModelId = resolveProviderModelForSave(
        selectedProviderData,
        modelId,
        devModeUnlocked,
      );
      const snapshot = await fetchProviderSnapshot();
      const accountIdForSave = buildProviderAccountId(
        selectedProvider as ProviderType,
        selectedAccountId,
        snapshot.vendors,
      );

      const effectiveApiKey = resolveProviderApiKeyForSave(
        selectedProvider,
        apiKey,
      );
      const accountPayload: ProviderAccount = {
        id: accountIdForSave,
        vendorId: selectedProvider as ProviderType,
        label:
          selectedProvider === 'custom'
            ? '自定义'
            : selectedProviderData?.name || selectedProvider,
        authMode: selectedProvider === 'ollama' ? 'local' : 'api_key',
        baseUrl: baseUrl.trim() || undefined,
        apiProtocol:
          selectedProvider === 'custom' || selectedProvider === 'ollama'
            ? apiProtocol
            : undefined,
        model: effectiveModelId,
        enabled: true,
        isDefault: false,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };

      /* 保存提供商配置（使用 upsert 端点，支持创建和更新） */
      const saveResp = selectedAccountId
        ? await upsertFetchRef.current({
            data: {
              providerId: accountIdForSave,
              updates: {
                label: accountPayload.label,
                authMode: accountPayload.authMode,
                baseUrl: accountPayload.baseUrl,
                apiProtocol: accountPayload.apiProtocol,
                model: accountPayload.model,
                enabled: accountPayload.enabled,
              },
              apiKey: effectiveApiKey,
            },
          })
        : await upsertFetchRef.current({
            data: { account: accountPayload, apiKey: effectiveApiKey },
          });

      const saveResult = saveResp.data;
      if (!saveResult?.success) {
        throw new Error(saveResult?.error || 'Failed to save provider config');
      }

      /* 设置默认提供商 */
      const defaultResp = await setDefaultFetch({
        data: {
          accountId: accountIdForSave,
        },
      });
      const defaultResult = defaultResp.data;

      if (!defaultResult.success) {
        throw new Error(
          defaultResult.error || 'Failed to set default provider',
        );
      }

      setSelectedAccountId(accountIdForSave);
      onConfiguredChange(true);
      success('验证成功');
    } catch (err) {
      setKeyValid(false);
      onConfiguredChange(false);
      error('Configuration failed: ' + String(err));
    } finally {
      setValidating(false);
    }
  };

  // Can the user submit?
  const isApiKeyRequired =
    requiresKey || (supportsApiKey && authMode === 'apikey');
  const canSubmit =
    selectedProvider &&
    (isApiKeyRequired ? apiKey.length > 0 : true) &&
    (showModelIdField ? modelId.trim().length > 0 : true) &&
    !useOAuthFlow;

  const handleSelectProvider = (providerId: string) => {
    onSelectProvider(providerId);
    setSelectedAccountId(null);
    onConfiguredChange(false);
    onApiKeyChange('');
    setKeyValid(null);
    setProviderMenuOpen(false);
    setAuthMode('oauth');
    setArkMode('apikey');
  };

  return (
    <div className="space-y-6">
      {/* Provider selector — dropdown */}
      <div className="space-y-2">
        <div className="flex items-center justify-between gap-3">
          <Label>选择 AI 提供商</Label>
          {selectedProvider && effectiveProviderDocsUrl && (
            <a
              href={effectiveProviderDocsUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="text-[13px] text-blue-500 hover:text-blue-600 font-medium inline-flex items-center gap-1"
            >
              查看文档
              <ExportOutlined style={{ fontSize: 12 }} />
            </a>
          )}
        </div>
        <div className="relative" ref={providerMenuRef}>
          <button
            type="button"
            aria-haspopup="listbox"
            aria-expanded={providerMenuOpen}
            onClick={() => setProviderMenuOpen((open) => !open)}
            className={cn(
              'w-full rounded-md border border-input bg-background px-3 py-2 text-sm',
              'flex items-center justify-between gap-2',
              'focus:outline-none focus:ring-2 focus:ring-ring',
            )}
          >
            <div className="flex items-center gap-2 min-w-0">
              {selectedProvider && selectedProviderData ? (
                selectedProviderIconUrl ? (
                  <img
                    src={selectedProviderIconUrl}
                    alt={selectedProviderData.name}
                    className={cn(
                      'h-4 w-4 shrink-0',
                      shouldInvertInDark(selectedProviderData.id) &&
                        'dark:invert',
                    )}
                  />
                ) : (
                  <span className="text-sm leading-none shrink-0">
                    {selectedProviderData.icon}
                  </span>
                )
              ) : (
                <span className="text-xs text-muted-foreground shrink-0">
                  —
                </span>
              )}
              <span
                className={cn(
                  'truncate text-left',
                  !selectedProvider && 'text-muted-foreground',
                )}
              >
                {selectedProviderData
                  ? `${selectedProviderData.id === 'custom' ? '自定义' : selectedProviderData.name}${selectedProviderData.model ? ` — ${selectedProviderData.model}` : ''}`
                  : '选择提供商'}
              </span>
            </div>
            <DownOutlined
              style={{ fontSize: 14 }}
              className={cn(
                'text-muted-foreground shrink-0 transition-transform',
                providerMenuOpen && 'rotate-180',
              )}
            />
          </button>

          {providerMenuOpen && (
            <div
              role="listbox"
              className="absolute z-20 mt-1 w-full rounded-md border border-border bg-popover shadow-md max-h-64 overflow-auto"
            >
              {providers.map((p) => {
                const iconUrl = getProviderIconUrl(p.id);
                const isSelected = selectedProvider === p.id;

                return (
                  <button
                    key={p.id}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    onClick={() => handleSelectProvider(p.id)}
                    className={cn(
                      'w-full px-3 py-2 text-left text-sm flex items-center justify-between gap-2',
                      'hover:bg-muted transition-colors',
                      isSelected && 'bg-muted/60',
                    )}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      {iconUrl ? (
                        <img
                          src={iconUrl}
                          alt={p.name}
                          className={cn(
                            'h-4 w-4 shrink-0',
                            shouldInvertInDark(p.id) && 'dark:invert',
                          )}
                        />
                      ) : (
                        <span className="text-sm leading-none shrink-0">
                          {p.icon}
                        </span>
                      )}
                      <span className="truncate">
                        {p.id === 'custom' ? '自定义' : p.name}
                        {p.model ? ` — ${p.model}` : ''}
                      </span>
                    </div>
                    {isSelected && (
                      <CheckOutlined
                        style={{ fontSize: 16 }}
                        className="text-primary shrink-0"
                      />
                    )}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Dynamic config fields based on selected provider */}
      {selectedProvider && (
        <motion.div
          key={selectedProvider}
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          className="space-y-4"
        >
          {codePlanPreset && (
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-3">
                <Label>coding plan预设</Label>
                {selectedProviderData?.codePlanDocsUrl && (
                  <a
                    href={selectedProviderData.codePlanDocsUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-[13px] text-primary hover:text-primary/80 font-medium inline-flex items-center gap-1"
                  >
                    查看文档
                    <ExportOutlined style={{ fontSize: 12 }} />
                  </a>
                )}
              </div>
              <div className="flex gap-2 text-sm">
                <button
                  type="button"
                  onClick={() => {
                    setArkMode('apikey');
                    setBaseUrl(selectedProviderData?.defaultBaseUrl || '');
                    if (modelId.trim() === codePlanPreset.modelId) {
                      setModelId(selectedProviderData?.defaultModelId || '');
                    }
                    onConfiguredChange(false);
                  }}
                  className={cn(
                    'flex-1 py-2 px-3 rounded-lg border transition-colors',
                    arkMode === 'apikey'
                      ? 'bg-primary/10 border-primary/30 font-medium'
                      : 'border-border bg-muted/40 text-muted-foreground hover:bg-muted',
                  )}
                >
                  API 密钥
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setArkMode('codeplan');
                    setBaseUrl(codePlanPreset.baseUrl);
                    setModelId(codePlanPreset.modelId);
                    onConfiguredChange(false);
                  }}
                  className={cn(
                    'flex-1 py-2 px-3 rounded-lg border transition-colors',
                    arkMode === 'codeplan'
                      ? 'bg-primary/10 border-primary/30 font-medium'
                      : 'border-border bg-muted/40 text-muted-foreground hover:bg-muted',
                  )}
                >
                  coding plan模式
                </button>
              </div>
              {arkMode === 'codeplan' && (
                <p className="text-xs text-muted-foreground">
                  使用coding plan预设配置，自动填充 Base URL 和模型 ID
                </p>
              )}
            </div>
          )}

          {/* Base URL field (for siliconflow, ollama, custom) */}
          {showBaseUrlField && (
            <div className="space-y-2">
              <Label htmlFor="baseUrl">Base URL</Label>
              <Input
                id="baseUrl"
                type="text"
                placeholder={getProtocolBaseUrlPlaceholder(apiProtocol)}
                value={baseUrl}
                onChange={(e) => {
                  setBaseUrl(e.target.value);
                  onConfiguredChange(false);
                }}
                autoComplete="off"
                className="bg-background border-input"
              />
            </div>
          )}

          {/* Model ID field (for siliconflow etc.) */}
          {showModelIdField && (
            <div className="space-y-2">
              <Label htmlFor="modelId">模型 ID</Label>
              <Input
                id="modelId"
                type="text"
                placeholder={
                  selectedProviderData?.modelIdPlaceholder ||
                  '例如：deepseek-ai/DeepSeek-V3'
                }
                value={modelId}
                onChange={(e) => {
                  setModelId(e.target.value);
                  onConfiguredChange(false);
                }}
                autoComplete="off"
                className="bg-background border-input"
              />
              <p className="text-xs text-muted-foreground">
                模型标识符，例如 deepseek-ai/DeepSeek-V3
              </p>
            </div>
          )}

          {selectedProvider === 'custom' && (
            <div className="space-y-2">
              <Label>协议</Label>
              <div className="flex gap-2 text-sm">
                <button
                  type="button"
                  onClick={() => {
                    setApiProtocol('openai-completions');
                    onConfiguredChange(false);
                  }}
                  className={cn(
                    'flex-1 py-2 px-3 rounded-lg border transition-colors',
                    apiProtocol === 'openai-completions'
                      ? 'bg-primary/10 border-primary/30 font-medium'
                      : 'border-border bg-muted/40 text-muted-foreground hover:bg-muted',
                  )}
                >
                  OpenAI Completions
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setApiProtocol('openai-responses');
                    onConfiguredChange(false);
                  }}
                  className={cn(
                    'flex-1 py-2 px-3 rounded-lg border transition-colors',
                    apiProtocol === 'openai-responses'
                      ? 'bg-primary/10 border-primary/30 font-medium'
                      : 'border-border bg-muted/40 text-muted-foreground hover:bg-muted',
                  )}
                >
                  OpenAI Responses
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setApiProtocol('anthropic-messages');
                    onConfiguredChange(false);
                  }}
                  className={cn(
                    'flex-1 py-2 px-3 rounded-lg border transition-colors',
                    apiProtocol === 'anthropic-messages'
                      ? 'bg-primary/10 border-primary/30 font-medium'
                      : 'border-border bg-muted/40 text-muted-foreground hover:bg-muted',
                  )}
                >
                  Anthropic
                </button>
              </div>
            </div>
          )}

          {/* Auth mode toggle for providers supporting both */}
          {isOAuth && supportsApiKey && (
            <div className="flex rounded-lg border overflow-hidden text-sm">
              <button
                onClick={() => setAuthMode('oauth')}
                className={cn(
                  'flex-1 py-2 px-3 transition-colors',
                  authMode === 'oauth'
                    ? 'bg-primary text-primary-foreground'
                    : 'hover:bg-muted text-muted-foreground',
                )}
              >
                OAuth 登录
              </button>
              <button
                onClick={() => setAuthMode('apikey')}
                className={cn(
                  'flex-1 py-2 px-3 transition-colors',
                  authMode === 'apikey'
                    ? 'bg-primary text-primary-foreground'
                    : 'hover:bg-muted text-muted-foreground',
                )}
              >
                API 密钥
              </button>
            </div>
          )}

          {/* API Key field (hidden for ollama) */}
          {(!isOAuth || (supportsApiKey && authMode === 'apikey')) && (
            <div className="space-y-2">
              <Label htmlFor="apiKey">API 密钥</Label>
              <div className="relative">
                <Input
                  id="apiKey"
                  type={showKey ? 'text' : 'password'}
                  placeholder={selectedProviderData?.placeholder}
                  value={apiKey}
                  onChange={(e) => {
                    onApiKeyChange(e.target.value);
                    onConfiguredChange(false);
                    setKeyValid(null);
                  }}
                  autoComplete="off"
                  className="pr-10 bg-background border-input"
                />
                <button
                  type="button"
                  onClick={() => setShowKey(!showKey)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                >
                  {showKey ? (
                    <EyeInvisibleOutlined style={{ fontSize: 16 }} />
                  ) : (
                    <EyeOutlined style={{ fontSize: 16 }} />
                  )}
                </button>
              </div>
            </div>
          )}

          {/* Device OAuth Trigger */}
          {useOAuthFlow && (
            <div className="space-y-4 pt-2">
              <div className="rounded-lg bg-primary/10 border border-primary/20 p-4 text-center">
                <p className="text-sm text-primary mb-3 block">
                  This provider requires signing in via your browser.
                </p>
                <Button
                  onClick={handleStartOAuth}
                  disabled={oauthFlowing}
                  className="w-full bg-primary hover:bg-primary/90 text-primary-foreground"
                >
                  {oauthFlowing ? (
                    <>
                      <LoadingOutlined
                        style={{ fontSize: 16, marginRight: 8 }}
                        className="animate-spin"
                      />{' '}
                      Waiting...
                    </>
                  ) : (
                    'Login with Browser'
                  )}
                </Button>
              </div>

              {/* OAuth Active State Modal / Inline View */}
              {oauthFlowing && (
                <div className="mt-4 p-4 border rounded-xl bg-card relative overflow-hidden">
                  {/* Background pulse effect */}
                  <div className="absolute inset-0 bg-primary/5 animate-pulse" />

                  <div className="relative z-10 flex flex-col items-center justify-center text-center space-y-4">
                    {oauthError ? (
                      <div className="text-red-400 space-y-2">
                        <CloseCircleOutlined
                          style={{ fontSize: 32 }}
                          className="mx-auto"
                        />
                        <p className="font-medium">Authentication Failed</p>
                        <p className="text-sm opacity-80">{oauthError}</p>
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={handleCancelOAuth}
                          className="mt-2"
                        >
                          Try Again
                        </Button>
                      </div>
                    ) : !oauthData ? (
                      <div className="space-y-3 py-4">
                        <LoadingOutlined
                          style={{ fontSize: 32 }}
                          className="animate-spin text-primary mx-auto"
                        />
                        <p className="text-sm text-muted-foreground animate-pulse">
                          Requesting secure login code...
                        </p>
                      </div>
                    ) : oauthData.mode === 'manual' ? (
                      <div className="space-y-4 w-full">
                        <div className="space-y-1">
                          <h3 className="font-medium text-lg">
                            Complete OpenAI Login
                          </h3>
                          <p className="text-sm text-muted-foreground text-left mt-2">
                            {oauthData.message ||
                              'Open the authorization page, complete login, then paste the callback URL or code below.'}
                          </p>
                        </div>

                        <Button
                          variant="secondary"
                          className="w-full"
                          onClick={() =>
                            invokeIpc(
                              'shell:openExternal',
                              oauthData.authorizationUrl,
                            )
                          }
                        >
                          <ExportOutlined
                            style={{ fontSize: 16, marginRight: 8 }}
                          />
                          Open Authorization Page
                        </Button>

                        <Input
                          placeholder="Paste callback URL or code"
                          value={manualCodeInput}
                          onChange={(e) => setManualCodeInput(e.target.value)}
                        />

                        <Button
                          className="w-full bg-primary hover:bg-primary/90 text-primary-foreground"
                          onClick={handleSubmitManualOAuthCode}
                          disabled={!manualCodeInput.trim()}
                        >
                          Submit Code
                        </Button>

                        <Button
                          variant="ghost"
                          size="sm"
                          className="w-full mt-2"
                          onClick={handleCancelOAuth}
                        >
                          Cancel
                        </Button>
                      </div>
                    ) : (
                      <div className="space-y-4 w-full">
                        <div className="space-y-1">
                          <h3 className="font-medium text-lg">Approve Login</h3>
                          <div className="text-sm text-muted-foreground text-left mt-2 space-y-1">
                            <p>1. Copy the authorization code below.</p>
                            <p>2. Open the login page in your browser.</p>
                            <p>3. Paste the code to approve access.</p>
                          </div>
                        </div>

                        <div className="flex items-center justify-center gap-2 p-3 bg-background border rounded-lg">
                          <code className="text-2xl font-mono tracking-widest font-bold text-primary">
                            {oauthData.userCode}
                          </code>
                          <Button
                            variant="ghost"
                            size="icon"
                            onClick={() => {
                              navigator.clipboard.writeText(oauthData.userCode);
                              success('Code copied to clipboard');
                            }}
                          >
                            <CopyOutlined style={{ fontSize: 16 }} />
                          </Button>
                        </div>

                        <Button
                          variant="secondary"
                          className="w-full"
                          onClick={() =>
                            invokeIpc(
                              'shell:openExternal',
                              oauthData.verificationUri,
                            )
                          }
                        >
                          <ExportOutlined
                            style={{ fontSize: 16, marginRight: 8 }}
                          />
                          Open Login Page
                        </Button>

                        <div className="flex items-center justify-center gap-2 text-xs text-muted-foreground pt-2">
                          <LoadingOutlined
                            style={{ fontSize: 12 }}
                            className="animate-spin"
                          />
                          <span>Waiting for approval in browser...</span>
                        </div>

                        <Button
                          variant="ghost"
                          size="sm"
                          className="w-full mt-2"
                          onClick={handleCancelOAuth}
                        >
                          Cancel
                        </Button>
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Validate & Save */}
          <Button
            onClick={handleValidateAndSave}
            disabled={!canSubmit || validating}
            className={cn('w-full', useOAuthFlow && 'hidden')}
          >
            {validating ? (
              <LoadingOutlined
                style={{ fontSize: 16, marginRight: 8 }}
                className="animate-spin"
              />
            ) : null}
            {requiresKey ? '验证并保存' : '保存'}
          </Button>

          {keyValid !== null && (
            <p
              className={cn(
                'text-sm text-center',
                keyValid ? 'text-green-400' : 'text-red-400',
              )}
            >
              {keyValid ? '✓ 验证成功' : '✗ 验证失败'}
            </p>
          )}

          <p className="text-sm text-muted-foreground text-center">
            密钥将安全存储在本地
          </p>
        </motion.div>
      )}
    </div>
  );
}

// NOTE: SkillsContent component removed - auto-install essential skills

// Installation status for each skill
type InstallStatus = 'pending' | 'installing' | 'completed' | 'failed';

interface SkillInstallState {
  id: string;
  name: string;
  description: string;
  status: InstallStatus;
}

interface InstallingContentProps {
  skills: DefaultSkill[];
  onComplete: (installedSkills: string[]) => void;
  onSkip: () => void;
}

function InstallingContent({
  skills,
  onComplete,
  onSkip,
}: InstallingContentProps) {
  const { error } = useMessage();
  const [skillStates, setSkillStates] = useState<SkillInstallState[]>(
    skills.map((s) => ({ ...s, status: 'pending' as InstallStatus })),
  );
  const [overallProgress, setOverallProgress] = useState(0);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const installStarted = useRef(false);

  // Real installation process
  useEffect(() => {
    if (installStarted.current) return;
    installStarted.current = true;

    const runRealInstall = async () => {
      try {
        // Step 1: Initialize all skills to 'installing' state for UI
        setSkillStates((prev) =>
          prev.map((s) => ({ ...s, status: 'installing' })),
        );
        setOverallProgress(10);

        // Step 2: Call the backend to install uv and setup Python
        const result = (await invokeIpc('uv:install-all')) as {
          success: boolean;
          error?: string;
        };

        if (result.success) {
          setSkillStates((prev) =>
            prev.map((s) => ({ ...s, status: 'completed' })),
          );
          setOverallProgress(100);

          await new Promise((resolve) => setTimeout(resolve, 800));
          onComplete(skills.map((s) => s.id));
        } else {
          setSkillStates((prev) =>
            prev.map((s) => ({ ...s, status: 'failed' })),
          );
          setErrorMessage(result.error || 'Unknown error during installation');
          error('Environment setup failed');
        }
      } catch (err) {
        setSkillStates((prev) => prev.map((s) => ({ ...s, status: 'failed' })));
        setErrorMessage(String(err));
        error('Installation error');
      }
    };

    runRealInstall();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [skills, onComplete]);

  const getStatusIcon = (status: InstallStatus) => {
    switch (status) {
      case 'pending':
        return (
          <div className="h-5 w-5 rounded-full border-2 border-slate-500" />
        );
      case 'installing':
        return (
          <LoadingOutlined
            style={{ fontSize: 20 }}
            className="text-primary animate-spin"
          />
        );
      case 'completed':
        return (
          <CheckCircleOutlined
            style={{ fontSize: 20 }}
            className="text-green-400"
          />
        );
      case 'failed':
        return (
          <CloseCircleOutlined
            style={{ fontSize: 20 }}
            className="text-red-400"
          />
        );
    }
  };

  const getStatusText = (skill: SkillInstallState) => {
    switch (skill.status) {
      case 'pending':
        return <span className="text-muted-foreground">等待中</span>;
      case 'installing':
        return <span className="text-primary">安装中</span>;
      case 'completed':
        return <span className="text-green-400">已安装</span>;
      case 'failed':
        return <span className="text-red-400">安装失败</span>;
    }
  };

  return (
    <div className="space-y-6">
      <div className="text-center">
        <div className="text-4xl mb-4">⚙️</div>
        <h2 className="text-xl font-semibold mb-2">正在安装</h2>
        <p className="text-muted-foreground">正在配置运行环境和默认技能</p>
      </div>

      {/* Progress bar */}
      <div className="space-y-2">
        <div className="flex justify-between text-sm">
          <span className="text-muted-foreground">安装进度</span>
          <span className="text-primary">{overallProgress}%</span>
        </div>
        <div className="h-2 bg-secondary rounded-full overflow-hidden">
          <motion.div
            className="h-full bg-primary"
            initial={{ width: 0 }}
            animate={{ width: `${overallProgress}%` }}
            transition={{ duration: 0.3 }}
          />
        </div>
      </div>

      {/* Skill list */}
      <div className="space-y-2 max-h-48 overflow-y-auto">
        {skillStates.map((skill) => (
          <motion.div
            key={skill.id}
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            className={cn(
              'flex items-center justify-between p-3 rounded-lg',
              skill.status === 'installing' ? 'bg-muted' : 'bg-muted/50',
            )}
          >
            <div className="flex items-center gap-3">
              {getStatusIcon(skill.status)}
              <div>
                <p className="font-medium">{skill.name}</p>
                <p className="text-xs text-muted-foreground">
                  {skill.description}
                </p>
              </div>
            </div>
            {getStatusText(skill)}
          </motion.div>
        ))}
      </div>

      {/* Error Message Display */}
      {errorMessage && (
        <motion.div
          initial={{ opacity: 0, scale: 0.95 }}
          animate={{ opacity: 1, scale: 1 }}
          className="p-4 rounded-lg bg-red-900/30 border border-red-500/50 text-red-200 text-sm"
        >
          <div className="flex items-start gap-2">
            <ExclamationCircleOutlined
              style={{ fontSize: 20 }}
              className="text-red-400 shrink-0 mt-0.5"
            />
            <div className="space-y-1">
              <p className="font-semibold">安装错误</p>
              <pre className="text-xs bg-muted/50 p-2 rounded overflow-x-auto whitespace-pre-wrap font-monospace">
                {errorMessage}
              </pre>
              <Button
                variant="link"
                className="text-red-400 p-0 h-auto text-xs underline"
                onClick={() => window.location.reload()}
              >
                重新开始
              </Button>
            </div>
          </div>
        </motion.div>
      )}

      {!errorMessage && (
        <p className="text-sm text-muted-foreground text-center">
          请稍候，正在配置环境...
        </p>
      )}
      <div className="flex justify-end">
        <Button
          variant="ghost"
          className="text-muted-foreground"
          onClick={onSkip}
        >
          跳过
        </Button>
      </div>
    </div>
  );
}
interface CompleteContentProps {
  selectedProvider: string | null;
  installedSkills: string[];
}

function CompleteContent({
  selectedProvider,
  installedSkills,
}: CompleteContentProps) {
  const gatewayStatus = useGatewayStore((state) => state.status);

  const providerData = providers.find((p) => p.id === selectedProvider);
  const defaultSkills = getDefaultSkills();
  const installedSkillNames = defaultSkills
    .filter((s) => installedSkills.includes(s.id))
    .map((s) => s.name)
    .join(', ');

  return (
    <div className="text-center space-y-6">
      <div className="text-6xl mb-4">🎉</div>
      <h2 className="text-xl font-semibold">设置完成</h2>
      <p className="text-muted-foreground">您已成功完成 OpenClaw 的初始设置</p>

      <div className="space-y-3 text-left max-w-md mx-auto">
        <div className="flex items-center justify-between p-3 rounded-lg bg-muted/50">
          <span>AI 提供商</span>
          <span className="text-green-400">
            {providerData ? (
              <span className="flex items-center gap-1.5">
                {getProviderIconUrl(providerData.id) ? (
                  <img
                    src={getProviderIconUrl(providerData.id)}
                    alt={providerData.name}
                    className={`h-4 w-4 inline-block ${shouldInvertInDark(providerData.id) ? 'dark:invert' : ''}`}
                  />
                ) : (
                  providerData.icon
                )}{' '}
                {providerData.id === 'custom' ? '自定义' : providerData.name}
              </span>
            ) : (
              '—'
            )}
          </span>
        </div>
        <div className="flex items-center justify-between p-3 rounded-lg bg-muted/50">
          <span>已安装组件</span>
          <span className="text-green-400">
            {installedSkillNames || `${installedSkills.length} 个已安装`}
          </span>
        </div>
        <div className="flex items-center justify-between p-3 rounded-lg bg-muted/50">
          <span>网关状态</span>
          <span
            className={
              gatewayStatus.state === 'running'
                ? 'text-green-400'
                : 'text-yellow-400'
            }
          >
            {gatewayStatus.state === 'running'
              ? '✓ 运行中'
              : gatewayStatus.state}
          </span>
        </div>
      </div>

      <p className="text-sm text-muted-foreground">
        点击下方按钮开始使用 OpenClaw
      </p>
    </div>
  );
}

export default Setup;
