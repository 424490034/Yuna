/**
 * 基础设置组件
 * 包含外观、网关、开发者模式、关于等设置项
 */
import { useEffect, useState, useCallback, useRef } from 'react';
import {
  SunOutlined,
  MoonOutlined,
  LaptopOutlined,
  ReloadOutlined,
  ExportOutlined,
  CopyOutlined,
  FileTextOutlined,
  DownloadOutlined,
} from '@ant-design/icons';
import { Button } from '../../../components/ui/button';
import { Label } from '../../../components/ui/label';
import { Switch } from '../../../components/ui/switch';
import { Separator } from '../../../components/ui/separator';
import { Badge } from '../../../components/ui/badge';
import { Input } from '../../../components/ui/input';
import { useMessage } from '../../../../../hooks/useMessage';
import { useSettingsStore } from '../../../stores/settings';
import { useGatewayStore } from '../../../stores/gateway';
import { useGatewayRestart } from '../../../apis/gateway';
import {
  getGatewayWsDiagnosticEnabled,
  invokeIpc,
  setGatewayWsDiagnosticEnabled,
  toUserMessage,
} from '../../../lib/api-client';
import { useSettingsEdit } from '../../../apis/settings';
import { useRequest } from '../../../../../hooks/useRequest';
import { NodeIPCServerUrl } from '../../../../../consts/request';
import { cn } from '../../../lib/utils';
import { useOpenClawThemeContext } from '../../../providers/OpenClawThemeProvider';
import { UpdateSettings } from '../../../components/settings/UpdateSettings';

/** 控制台UI信息类型 */
type ControlUiInfo = {
  url: string;
  token: string;
  port: number;
};

/** 安全转换为字符串，防止对象被渲染为 [object Object] */
function safeToString(value: unknown): string {
  if (value === undefined || value === null) return '';
  if (typeof value === 'string') return value;
  if (value instanceof Error) return value.message || String(value);
  try {
    const str = String(value);
    if (str === '[object Object]') {
      return JSON.stringify(value);
    }
    return str;
  } catch {
    return String(value);
  }
}

/* ANSI转义码正则，匹配ESC序列（颜色/光标/样式等控制码），使用String.fromCharCode避免no-control-regex */
const ANSI_REGEX = new RegExp(
  `[${String.fromCharCode(0x1b)}${String.fromCharCode(0x9b)}]\\[[0-9;]*[a-zA-Z]`,
  'gu',
);

/** 剥离ANSI转义码，防止终端颜色码在HTML中显示为乱码 */
function stripAnsi(text: string): string {
  return text.replace(ANSI_REGEX, '');
}

/** Doctor诊断结果类型 */
type DoctorResultType = {
  mode: 'diagnose' | 'fix';
  success: boolean;
  exitCode: number | null;
  stdout: string;
  stderr: string;
  command: string;
  cwd: string;
  durationMs: number;
  timedOut?: boolean;
  error?: string;
};

/** BasicSettings组件属性 */
interface BasicSettingsProps {
  /** 是否显示Header（默认false） */
  showHeader?: boolean;
}

/** 外观设置组件 */
function AppearanceSection() {
  const { themeMode: theme, setThemeMode: setTheme } =
    useOpenClawThemeContext();

  /* 设置编辑 hook */
  const [, settingsEditFetch] = useSettingsEdit();
  const settingsEditFetchRef = useRef(settingsEditFetch);
  settingsEditFetchRef.current = settingsEditFetch;

  /** 主题切换处理函数（同步持久化到后端 API） */
  const handleThemeChange = useCallback(
    async (mode: 'light' | 'dark' | 'system') => {
      setTheme(mode);
      try {
        await settingsEditFetchRef.current({ data: { theme: mode } });
      } catch {
        // 持久化失败不影响前端体验
      }
    },
    [setTheme],
  );

  return (
    <div>
      <h2
        className="text-3xl font-serif text-foreground mb-6 font-normal tracking-tight"
        style={{
          fontFamily: 'Georgia, Cambria, "Times New Roman", Times, serif',
        }}
      >
        外观
      </h2>
      <div className="space-y-6">
        <div className="space-y-3">
          <Label className="text-[15px] font-medium text-foreground/80">
            主题
          </Label>
          <div className="flex flex-wrap gap-2">
            <Button
              variant={theme === 'light' ? 'secondary' : 'outline'}
              className={cn(
                'rounded-full px-5 h-10 border-border',
                theme === 'light'
                  ? 'bg-primary/20 text-foreground border-primary/30'
                  : 'bg-transparent text-muted-foreground hover:bg-muted',
              )}
              onClick={() => void handleThemeChange('light')}
            >
              <SunOutlined style={{ fontSize: 16, marginRight: 8 }} />
              浅色
            </Button>
            <Button
              variant={theme === 'dark' ? 'secondary' : 'outline'}
              className={cn(
                'rounded-full px-5 h-10 border-border',
                theme === 'dark'
                  ? 'bg-primary/20 text-foreground border-primary/30'
                  : 'bg-transparent text-muted-foreground hover:bg-muted',
              )}
              onClick={() => void handleThemeChange('dark')}
            >
              <MoonOutlined style={{ fontSize: 16, marginRight: 8 }} />
              深色
            </Button>
            <Button
              variant={theme === 'system' ? 'secondary' : 'outline'}
              className={cn(
                'rounded-full px-5 h-10 border-border',
                theme === 'system'
                  ? 'bg-primary/20 text-foreground border-primary/30'
                  : 'bg-transparent text-muted-foreground hover:bg-muted',
              )}
              onClick={() => void handleThemeChange('system')}
            >
              <LaptopOutlined style={{ fontSize: 16, marginRight: 8 }} />
              跟随系统
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}

/** 网关设置组件 */
function GatewaySection() {
  const {
    gatewayAutoStart,
    setGatewayAutoStart,
    devModeUnlocked,
    setDevModeUnlocked,
  } = useSettingsStore();

  /* 设置编辑 hook */
  const [, settingsEditFetch] = useSettingsEdit();
  const settingsEditFetchRef = useRef(settingsEditFetch);
  settingsEditFetchRef.current = settingsEditFetch;

  const { status: gatewayStatus } = useGatewayStore();
  /* 重启 Gateway hook */
  const [, gatewayRestartFetch] = useGatewayRestart();
  /* gatewayRestartFetch 的 ref */
  const gatewayRestartFetchRef = useRef(gatewayRestartFetch);
  gatewayRestartFetchRef.current = gatewayRestartFetch;
  const [showLogs, setShowLogs] = useState(false);
  const [logContent, setLogContent] = useState('');

  /* 日志查询请求hook（手动触发） */
  const [, logsQueryFetch] = useRequest<{ content: string }>(
    {
      url: NodeIPCServerUrl.OpenClawLogsQuery,
      method: 'get',
    },
    { manual: true },
  );
  /* 存储fetch函数引用 */
  const logsQueryFetchRef = useRef(logsQueryFetch);
  logsQueryFetchRef.current = logsQueryFetch;

  /* 日志目录请求hook（手动触发） */
  const [, logsDirFetch] = useRequest<{ dir: string | null }>(
    {
      url: NodeIPCServerUrl.OpenClawLogsDir,
    },
    { manual: true },
  );
  /* 存储fetch函数引用 */
  const logsDirFetchRef = useRef(logsDirFetch);
  logsDirFetchRef.current = logsDirFetch;

  /** 显示日志处理函数 */
  const handleShowLogs = useCallback(async () => {
    try {
      const response = await logsQueryFetchRef.current();
      const logs = response.data;
      setLogContent(logs.content);
      setShowLogs(true);
    } catch {
      setLogContent('(加载日志失败)');
      setShowLogs(true);
    }
  }, []);

  /** 打开日志目录处理函数 */
  const handleOpenLogDir = useCallback(async () => {
    try {
      const response = await logsDirFetchRef.current();
      const { dir: logDir } = response.data;
      if (logDir) {
        await invokeIpc('shell:showItemInFolder', logDir);
      }
    } catch {
      // 忽略错误
    }
  }, []);

  /** 网关自动启动切换处理函数（同步持久化到后端 API） */
  const handleGatewayAutoStartChange = useCallback(
    async (value: boolean) => {
      setGatewayAutoStart(value);
      try {
        await settingsEditFetchRef.current({ data: { gatewayAutoStart: value } });
      } catch {
        // 持久化失败时回滚前端状态
        setGatewayAutoStart(!value);
      }
    },
    [setGatewayAutoStart],
  );

  /** 开发者模式切换处理函数（同步持久化到后端 API） */
  const handleDevModeUnlockedChange = useCallback(
    async (value: boolean) => {
      setDevModeUnlocked(value);
      try {
        await settingsEditFetchRef.current({ data: { devModeUnlocked: value } });
      } catch {
        // 持久化失败时回滚前端状态
        setDevModeUnlocked(!value);
      }
    },
    [setDevModeUnlocked],
  );

  return (
    <div>
      <h2
        className="text-3xl font-serif text-foreground mb-6 font-normal tracking-tight"
        style={{
          fontFamily: 'Georgia, Cambria, "Times New Roman", Times, serif',
        }}
      >
        网关
      </h2>
      <div className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <Label className="text-[15px] font-medium text-foreground">
              状态
            </Label>
            <p className="text-[13px] text-muted-foreground mt-1">
              端口: {gatewayStatus.port}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div
              className={cn(
                'flex items-center gap-1.5 px-3 py-1.5 rounded-full text-[13px] font-medium border',
                gatewayStatus.state === 'running'
                  ? 'bg-green-500/10 text-green-600 dark:text-green-400 border-green-500/20'
                  : gatewayStatus.state === 'error'
                    ? 'bg-red-500/10 text-red-600 dark:text-red-400 border-red-500/20'
                    : 'bg-muted text-muted-foreground border-transparent',
              )}
            >
              <div
                className={cn(
                  'w-1.5 h-1.5 rounded-full',
                  gatewayStatus.state === 'running'
                    ? 'bg-green-500'
                    : gatewayStatus.state === 'error'
                      ? 'bg-red-500'
                      : 'bg-muted-foreground',
                )}
              />
              {gatewayStatus.state}
            </div>
            <Button
              variant="outline"
              size="sm"
              onClick={() => void gatewayRestartFetchRef.current()}
              className="rounded-full h-8 px-4 border-border bg-transparent hover:bg-muted"
            >
              <ReloadOutlined style={{ fontSize: 14, marginRight: 6 }} />
              重启
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={handleShowLogs}
              className="rounded-full h-8 px-4 border-border bg-transparent hover:bg-muted"
            >
              <FileTextOutlined style={{ fontSize: 14, marginRight: 6 }} />
              日志
            </Button>
          </div>
        </div>

        {showLogs && (
          <div className="p-4 rounded-2xl bg-muted border border-border">
            <div className="flex items-center justify-between mb-3">
              <p className="font-medium text-[14px]">应用日志</p>
              <div className="flex gap-2">
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-7 text-[12px] rounded-full hover:bg-muted"
                  onClick={handleOpenLogDir}
                >
                  <ExportOutlined style={{ fontSize: 12, marginRight: 6 }} />
                  打开文件夹
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-7 text-[12px] rounded-full hover:bg-muted"
                  onClick={() => setShowLogs(false)}
                >
                  关闭
                </Button>
              </div>
            </div>
            <pre className="text-[12px] text-foreground bg-card p-4 rounded-xl max-h-60 overflow-auto whitespace-pre-wrap font-mono border border-border shadow-inner">
              {logContent || '暂无日志'}
            </pre>
          </div>
        )}

        <div className="flex items-center justify-between">
          <div>
            <Label className="text-[15px] font-medium text-foreground">
              自动启动
            </Label>
            <p className="text-[13px] text-muted-foreground mt-1">
              应用启动时自动启动网关
            </p>
          </div>
          <Switch
            checked={gatewayAutoStart}
            onCheckedChange={handleGatewayAutoStartChange}
          />
        </div>

        <div className="flex items-center justify-between">
          <div>
            <Label className="text-[15px] font-medium text-foreground">
              开发者模式
            </Label>
            <p className="text-[13px] text-muted-foreground mt-1">
              启用高级调试功能
            </p>
          </div>
          <Switch
            checked={devModeUnlocked}
            onCheckedChange={handleDevModeUnlockedChange}
          />
        </div>
      </div>
    </div>
  );
}

/** 开发者设置组件 */
function DeveloperSection() {
  const { success, error } = useMessage();
  const {
    proxyEnabled,
    proxyServer,
    proxyHttpServer,
    proxyHttpsServer,
    proxyAllServer,
    proxyBypassRules,
    setProxyEnabled,
    setProxyServer,
    setProxyHttpServer,
    setProxyHttpsServer,
    setProxyAllServer,
    setProxyBypassRules,
    devModeUnlocked,
  } = useSettingsStore();

  /* 设置编辑 hook */
  const [, settingsEditFetch] = useSettingsEdit();
  const settingsEditFetchRef = useRef(settingsEditFetch);
  settingsEditFetchRef.current = settingsEditFetch;

  const [controlUiInfo, setControlUiInfo] = useState<ControlUiInfo | null>(
    null,
  );
  const [openclawCliCommand, setOpenclawCliCommand] = useState('');
  const [openclawCliError, setOpenclawCliError] = useState<string | null>(null);
  const [cliInstalling, setCliInstalling] = useState(false);
  const [proxyServerDraft, setProxyServerDraft] = useState('');
  const [proxyHttpServerDraft, setProxyHttpServerDraft] = useState('');
  const [proxyHttpsServerDraft, setProxyHttpsServerDraft] = useState('');
  const [proxyAllServerDraft, setProxyAllServerDraft] = useState('');
  const [proxyBypassRulesDraft, setProxyBypassRulesDraft] = useState('');
  const [proxyEnabledDraft, setProxyEnabledDraft] = useState(false);
  const [savingProxy, setSavingProxy] = useState(false);
  const [wsDiagnosticEnabled, setWsDiagnosticEnabled] = useState(false);
  const [doctorRunningMode, setDoctorRunningMode] = useState<
    'diagnose' | 'fix' | null
  >(null);
  const [doctorResult, setDoctorResult] = useState<DoctorResultType | null>(
    null,
  );

  /* 控制台UI请求hook（手动触发） */
  const [, controlUiFetch] = useRequest<{
    success: boolean;
    url?: string;
    token?: string;
    port?: number;
  }>(
    {
      url: NodeIPCServerUrl.OpenClawGatewayControlUI,
    },
    { manual: true },
  );
  /* 存储fetch函数引用 */
  const controlUiFetchRef = useRef(controlUiFetch);
  controlUiFetchRef.current = controlUiFetch;

  /* Doctor诊断请求hook（手动触发，120秒超时因为doctor命令耗时长） */
  const [, appDoctorFetch] = useRequest<
    DoctorResultType,
    { mode: 'diagnose' | 'fix' }
  >(
    {
      url: NodeIPCServerUrl.OpenClawAppDoctor,
      method: 'post',
      timeout: 120_000,
    },
    { manual: true },
  );
  /* 存储fetch函数引用 */
  const appDoctorFetchRef = useRef(appDoctorFetch);
  appDoctorFetchRef.current = appDoctorFetch;

  const isWindows = window.electron?.platform === 'win32';
  const showCliTools = true;

  /** 刷新控制台UI信息 */
  const refreshControlUiInfo = useCallback(async () => {
    try {
      const response = await controlUiFetchRef.current();
      const result = response.data;
      if (
        result.success &&
        result.url &&
        result.token &&
        typeof result.port === 'number'
      ) {
        setControlUiInfo({
          url: result.url,
          token: result.token,
          port: result.port,
        });
      }
    } catch {
      // 忽略刷新错误
    }
  }, []);

  /** 复制网关令牌 */
  const handleCopyGatewayToken = useCallback(async () => {
    if (!controlUiInfo?.token) return;
    try {
      await navigator.clipboard.writeText(controlUiInfo.token);
      success('已复制令牌');
    } catch (err) {
      error(`复制失败: ${String(err)}`);
    }
  }, [controlUiInfo, success, error]);

  /** 运行OpenClaw Doctor诊断或修复 */
  const handleRunOpenClawDoctor = useCallback(
    async (mode: 'diagnose' | 'fix') => {
      setDoctorRunningMode(mode);
      try {
        const response = await appDoctorFetchRef.current({
          data: { mode },
        });
        const raw = response.data;
        /* 安全处理：确保后端返回的字段类型正确，防止对象被当文本显示 */
        const result: DoctorResultType = {
          mode: raw.mode,
          success: raw.success,
          exitCode: raw.exitCode ?? null,
          stdout: safeToString(raw.stdout),
          stderr: safeToString(raw.stderr),
          command: safeToString(raw.command),
          cwd: safeToString(raw.cwd),
          durationMs: typeof raw.durationMs === 'number' ? raw.durationMs : 0,
          timedOut: raw.timedOut,
          error: safeToString(raw.error) || undefined,
        };
        setDoctorResult(result);
        if (result.success) {
          success(mode === 'fix' ? '修复成功' : '诊断完成');
        } else {
          error(result.error || (mode === 'fix' ? '修复失败' : '诊断发现问题'));
        }
      } catch (err) {
        /* 提取可读错误消息，兼容各种异常类型 */
        let errorMessage = toUserMessage(err);
        if (!errorMessage || errorMessage === '[object Object]') {
          const axiosErr = err as { code?: string; message?: string };
          if (
            axiosErr?.code === 'ECONNABORTED' ||
            axiosErr?.code === 'ERR_CANCELED'
          ) {
            errorMessage = '请求超时，请稍后重试';
          } else if (
            typeof axiosErr?.message === 'string' &&
            axiosErr.message
          ) {
            errorMessage = axiosErr.message;
          } else {
            errorMessage = mode === 'fix' ? '修复执行失败' : '诊断执行失败';
          }
        }
        error(errorMessage);
        setDoctorResult({
          mode,
          success: false,
          exitCode: null,
          stdout: '',
          stderr: '',
          command:
            mode === 'fix'
              ? 'openclaw doctor --fix --yes --non-interactive'
              : 'openclaw doctor',
          cwd: '',
          durationMs: 0,
          error: errorMessage,
        });
      } finally {
        setDoctorRunningMode(null);
      }
    },
    [success, error],
  );

  /** 复制Doctor输出结果 */
  const handleCopyDoctorOutput = useCallback(async () => {
    if (!doctorResult) return;
    const payload = [
      `command: ${doctorResult.command}`,
      `cwd: ${doctorResult.cwd}`,
      `exitCode: ${doctorResult.exitCode ?? 'null'}`,
      `durationMs: ${doctorResult.durationMs}`,
      '',
      '[stdout]',
      doctorResult.stdout.trim() || '(empty)',
      '',
      '[stderr]',
      doctorResult.stderr.trim() || '(empty)',
    ].join('\n');

    try {
      await navigator.clipboard.writeText(payload);
      success('已复制诊断输出');
    } catch (err) {
      error(`复制失败: ${String(err)}`);
    }
  }, [doctorResult, success, error]);

  /** 复制CLI命令 */
  const handleCopyCliCommand = useCallback(async () => {
    if (!openclawCliCommand) return;
    try {
      await navigator.clipboard.writeText(openclawCliCommand);
      success('已复制命令');
    } catch (err) {
      error(`复制失败: ${String(err)}`);
    }
  }, [openclawCliCommand, success, error]);

  /** 手动安装 CLI 到 PATH */
  const handleInstallCli = useCallback(async () => {
    setCliInstalling(true);
    try {
      const result = await invokeIpc<{
        success: boolean;
        command?: string;
        shimCreated?: boolean;
        pathUpdated?: boolean;
        shimPath?: string;
        error?: string;
      }>('openclaw:installCli');
      if (result.command) {
        setOpenclawCliCommand(result.command);
        setOpenclawCliError(null);
      }
      if (result.success && result.pathUpdated) {
        success('CLI 已安装到 PATH，请重新打开终端窗口生效');
      } else if (result.success && !result.pathUpdated) {
        error(
          'CLI shim 已创建，但 PATH 更新失败。请尝试以管理员身份运行本应用',
        );
      } else {
        error(result.error || 'CLI 安装失败');
      }
    } catch (err) {
      error(`CLI 安装失败: ${toUserMessage(err)}`);
    } finally {
      setCliInstalling(false);
    }
  }, [success, error]);

  /** 保存代理设置 */
  const handleSaveProxySettings = useCallback(async () => {
    setSavingProxy(true);
    try {
      const normalizedProxyServer = proxyServerDraft.trim();
      const normalizedHttpServer = proxyHttpServerDraft.trim();
      const normalizedHttpsServer = proxyHttpsServerDraft.trim();
      const normalizedAllServer = proxyAllServerDraft.trim();
      const normalizedBypassRules = proxyBypassRulesDraft.trim();
      await settingsEditFetchRef.current({
        data: {
          proxyEnabled: proxyEnabledDraft,
          proxyServer: normalizedProxyServer,
          proxyHttpServer: normalizedHttpServer,
          proxyHttpsServer: normalizedHttpsServer,
          proxyAllServer: normalizedAllServer,
          proxyBypassRules: normalizedBypassRules,
        },
      });

      setProxyServer(normalizedProxyServer);
      setProxyHttpServer(normalizedHttpServer);
      setProxyHttpsServer(normalizedHttpsServer);
      setProxyAllServer(normalizedAllServer);
      setProxyBypassRules(normalizedBypassRules);
      setProxyEnabled(proxyEnabledDraft);

      success('代理设置已保存');
    } catch (err) {
      error(`保存代理设置失败: ${toUserMessage(err)}`);
    } finally {
      setSavingProxy(false);
    }
  }, [
    proxyServerDraft,
    proxyHttpServerDraft,
    proxyHttpsServerDraft,
    proxyAllServerDraft,
    proxyBypassRulesDraft,
    proxyEnabledDraft,
    setProxyServer,
    setProxyHttpServer,
    setProxyHttpsServer,
    setProxyAllServer,
    setProxyBypassRules,
    setProxyEnabled,
    success,
    error,
  ]);

  /** WebSocket诊断开关切换 */
  const handleWsDiagnosticToggle = useCallback(
    (enabled: boolean) => {
      setGatewayWsDiagnosticEnabled(enabled);
      setWsDiagnosticEnabled(enabled);
      success(enabled ? 'WebSocket 诊断已启用' : 'WebSocket 诊断已禁用');
    },
    [success],
  );

  useEffect(() => {
    if (!showCliTools) return;
    let cancelled = false;

    (async () => {
      try {
        const result = await invokeIpc<{
          success: boolean;
          command?: string;
          error?: string;
        }>('openclaw:getCliCommand');
        if (cancelled) return;
        if (result.success && result.command) {
          setOpenclawCliCommand(result.command);
          setOpenclawCliError(null);
        } else {
          setOpenclawCliCommand('');
          setOpenclawCliError(result.error || 'OpenClaw CLI 不可用');
        }
      } catch (err) {
        if (cancelled) return;
        setOpenclawCliCommand('');
        setOpenclawCliError(String(err));
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [devModeUnlocked, showCliTools]);

  useEffect(() => {
    setWsDiagnosticEnabled(getGatewayWsDiagnosticEnabled());
  }, []);

  useEffect(() => {
    setProxyEnabledDraft(proxyEnabled);
  }, [proxyEnabled]);

  useEffect(() => {
    setProxyServerDraft(proxyServer);
  }, [proxyServer]);

  useEffect(() => {
    setProxyHttpServerDraft(proxyHttpServer);
  }, [proxyHttpServer]);

  useEffect(() => {
    setProxyHttpsServerDraft(proxyHttpsServer);
  }, [proxyHttpsServer]);

  useEffect(() => {
    setProxyAllServerDraft(proxyAllServer);
  }, [proxyAllServer]);

  useEffect(() => {
    setProxyBypassRulesDraft(proxyBypassRules);
  }, [proxyBypassRules]);

  if (!devModeUnlocked) return null;

  return (
    <>
      <Separator className="bg-border" />
      <div>
        <h2
          className="text-3xl font-serif text-foreground mb-6 font-normal tracking-tight"
          style={{
            fontFamily: 'Georgia, Cambria, "Times New Roman", Times, serif',
          }}
        >
          开发者
        </h2>
        <div className="space-y-8">
          {/* 网关代理配置 */}
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <Label className="text-[14px] font-medium text-foreground/80">
                  网关代理
                </Label>
                <p className="text-[13px] text-muted-foreground">
                  配置网关的代理设置
                </p>
              </div>
              <Switch
                checked={proxyEnabledDraft}
                onCheckedChange={setProxyEnabledDraft}
              />
            </div>

            {proxyEnabledDraft && (
              <div className="space-y-4 pt-2">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="space-y-2">
                    <Label
                      htmlFor="proxy-server"
                      className="text-[13px] text-foreground/80"
                    >
                      代理服务器
                    </Label>
                    <Input
                      id="proxy-server"
                      value={proxyServerDraft}
                      onChange={(event) =>
                        setProxyServerDraft(event.target.value)
                      }
                      placeholder="http://127.0.0.1:7890"
                      className="h-10 rounded-xl bg-muted border-transparent font-mono text-[13px]"
                    />
                    <p className="text-[11px] text-muted-foreground">
                      默认代理服务器地址
                    </p>
                  </div>

                  <div className="space-y-2">
                    <Label
                      htmlFor="proxy-http-server"
                      className="text-[13px] text-foreground/80"
                    >
                      HTTP 代理
                    </Label>
                    <Input
                      id="proxy-http-server"
                      value={proxyHttpServerDraft}
                      onChange={(event) =>
                        setProxyHttpServerDraft(event.target.value)
                      }
                      placeholder={proxyServerDraft || 'http://127.0.0.1:7890'}
                      className="h-10 rounded-xl bg-muted border-transparent font-mono text-[13px]"
                    />
                    <p className="text-[11px] text-muted-foreground">
                      HTTP 请求代理地址
                    </p>
                  </div>

                  <div className="space-y-2">
                    <Label
                      htmlFor="proxy-https-server"
                      className="text-[13px] text-foreground/80"
                    >
                      HTTPS 代理
                    </Label>
                    <Input
                      id="proxy-https-server"
                      value={proxyHttpsServerDraft}
                      onChange={(event) =>
                        setProxyHttpsServerDraft(event.target.value)
                      }
                      placeholder={proxyServerDraft || 'http://127.0.0.1:7890'}
                      className="h-10 rounded-xl bg-muted border-transparent font-mono text-[13px]"
                    />
                    <p className="text-[11px] text-muted-foreground">
                      HTTPS 请求代理地址
                    </p>
                  </div>

                  <div className="space-y-2">
                    <Label
                      htmlFor="proxy-all-server"
                      className="text-[13px] text-foreground/80"
                    >
                      全局代理
                    </Label>
                    <Input
                      id="proxy-all-server"
                      value={proxyAllServerDraft}
                      onChange={(event) =>
                        setProxyAllServerDraft(event.target.value)
                      }
                      placeholder={
                        proxyServerDraft || 'socks5://127.0.0.1:7891'
                      }
                      className="h-10 rounded-xl bg-muted border-transparent font-mono text-[13px]"
                    />
                    <p className="text-[11px] text-muted-foreground">
                      所有请求使用的代理地址
                    </p>
                  </div>
                </div>

                <div className="space-y-2">
                  <Label
                    htmlFor="proxy-bypass"
                    className="text-[13px] text-foreground/80"
                  >
                    绕过规则
                  </Label>
                  <Input
                    id="proxy-bypass"
                    value={proxyBypassRulesDraft}
                    onChange={(event) =>
                      setProxyBypassRulesDraft(event.target.value)
                    }
                    placeholder="<local>;localhost;127.0.0.1;::1"
                    className="h-10 rounded-xl bg-muted border-transparent font-mono text-[13px]"
                  />
                  <p className="text-[11px] text-muted-foreground">
                    不使用代理的地址列表
                  </p>
                </div>

                <div className="flex items-center gap-4 pt-2">
                  <Button
                    variant="outline"
                    onClick={handleSaveProxySettings}
                    disabled={savingProxy}
                    className="rounded-xl h-10 px-5 bg-transparent border-border hover:bg-muted"
                  >
                    <ReloadOutlined
                      style={{ fontSize: 16, marginRight: 8 }}
                      className={savingProxy ? 'animate-spin' : ''}
                    />
                    {savingProxy ? '保存中...' : '保存'}
                  </Button>
                  <p className="text-[12px] text-muted-foreground">
                    保存后需要重启网关生效
                  </p>
                </div>
              </div>
            )}
          </div>

          {/* 网关令牌 */}
          <div className="space-y-4 pt-4">
            <Label className="text-[14px] font-medium text-foreground/80">
              网关令牌
            </Label>
            <p className="text-[13px] text-muted-foreground">
              用于访问网关控制台的认证令牌
            </p>
            <div className="flex flex-wrap gap-2">
              <Input
                readOnly
                value={controlUiInfo?.token || ''}
                placeholder="令牌不可用"
                className="font-mono text-[13px] h-10 rounded-xl bg-muted border-transparent flex-1 min-w-[200px]"
              />
              <Button
                type="button"
                variant="outline"
                onClick={refreshControlUiInfo}
                disabled={!devModeUnlocked}
                className="rounded-xl h-10 px-4 bg-transparent border-border hover:bg-muted"
              >
                <ReloadOutlined style={{ fontSize: 16, marginRight: 8 }} />
                加载
              </Button>
              <Button
                type="button"
                variant="outline"
                onClick={handleCopyGatewayToken}
                disabled={!controlUiInfo?.token}
                className="rounded-xl h-10 px-4 bg-transparent border-border hover:bg-muted"
              >
                <CopyOutlined style={{ fontSize: 16, marginRight: 8 }} />
                复制
              </Button>
            </div>
          </div>

          {/* 命令行工具 */}
          {showCliTools && (
            <div className="space-y-3">
              <Label className="text-[15px] font-medium text-foreground">
                命令行工具
              </Label>
              <p className="text-[13px] text-muted-foreground">
                在终端中使用 OpenClaw CLI
              </p>
              {isWindows && (
                <p className="text-[12px] text-muted-foreground">
                  建议在 PowerShell 中使用
                </p>
              )}
              <div className="flex flex-wrap gap-2">
                <Input
                  readOnly
                  value={openclawCliCommand}
                  placeholder={openclawCliError || '命令不可用'}
                  className="font-mono text-[13px] h-10 rounded-xl bg-muted border-transparent flex-1 min-w-[200px]"
                />
                <Button
                  type="button"
                  variant="outline"
                  onClick={handleInstallCli}
                  disabled={cliInstalling}
                  className="rounded-xl h-10 px-4 bg-transparent border-border hover:bg-muted"
                >
                  <DownloadOutlined style={{ fontSize: 16, marginRight: 8 }} />
                  {cliInstalling ? '安装中...' : '安装到 PATH'}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  onClick={handleCopyCliCommand}
                  disabled={!openclawCliCommand}
                  className="rounded-xl h-10 px-4 bg-transparent border-border hover:bg-muted"
                >
                  <CopyOutlined style={{ fontSize: 16, marginRight: 8 }} />
                  复制
                </Button>
              </div>
            </div>
          )}

          {/* 诊断工具 */}
          <div className="space-y-4">
            <div className="flex items-center justify-between gap-3">
              <div>
                <Label className="text-[14px] font-medium text-foreground">
                  诊断工具
                </Label>
                <p className="text-[13px] text-muted-foreground mt-1">
                  运行 OpenClaw Doctor 诊断和修复问题
                </p>
              </div>
              <div className="flex gap-2">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => void handleRunOpenClawDoctor('diagnose')}
                  disabled={doctorRunningMode !== null}
                  className="rounded-xl h-10 px-4 bg-transparent border-border hover:bg-muted"
                >
                  <ReloadOutlined
                    style={{ fontSize: 16, marginRight: 8 }}
                    className={
                      doctorRunningMode === 'diagnose' ? 'animate-spin' : ''
                    }
                  />
                  {doctorRunningMode === 'diagnose' ? '运行中...' : '运行诊断'}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => void handleRunOpenClawDoctor('fix')}
                  disabled={doctorRunningMode !== null}
                  className="rounded-xl h-10 px-4 bg-transparent border-border hover:bg-muted"
                >
                  <ReloadOutlined
                    style={{ fontSize: 16, marginRight: 8 }}
                    className={
                      doctorRunningMode === 'fix' ? 'animate-spin' : ''
                    }
                  />
                  {doctorRunningMode === 'fix' ? '运行中...' : '运行修复'}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  onClick={handleCopyDoctorOutput}
                  disabled={!doctorResult}
                  className="rounded-xl h-10 px-4 bg-transparent border-border hover:bg-muted"
                >
                  <CopyOutlined style={{ fontSize: 16, marginRight: 8 }} />
                  复制
                </Button>
              </div>
            </div>

            {doctorResult && (
              <div className="space-y-3 rounded-2xl border border-border p-5 bg-muted">
                <div className="flex flex-wrap gap-2 text-[12px]">
                  <Badge
                    variant={doctorResult.success ? 'secondary' : 'destructive'}
                    className="rounded-full px-3 py-1"
                  >
                    {doctorResult.mode === 'fix'
                      ? doctorResult.success
                        ? '修复成功'
                        : '修复失败'
                      : doctorResult.success
                        ? '诊断正常'
                        : '发现问题'}
                  </Badge>
                  <Badge variant="outline" className="rounded-full px-3 py-1">
                    退出码: {doctorResult.exitCode ?? 'null'}
                  </Badge>
                  <Badge variant="outline" className="rounded-full px-3 py-1">
                    耗时: {Math.round(doctorResult.durationMs)}ms
                  </Badge>
                </div>
                <div className="space-y-1 text-[12px] text-muted-foreground font-mono break-all">
                  <p>命令: {doctorResult.command}</p>
                  <p>工作目录: {doctorResult.cwd || '-'}</p>
                  {doctorResult.error && <p>错误: {doctorResult.error}</p>}
                </div>
                <div className="grid gap-3 md:grid-cols-2">
                  <div className="space-y-2">
                    <p className="text-[12px] font-semibold text-foreground/80">
                      标准输出
                    </p>
                    <pre className="max-h-72 overflow-auto rounded-xl border border-border bg-card p-3 text-[11px] font-mono whitespace-pre-wrap break-words">
                      {stripAnsi(doctorResult.stdout.trim()) || '(空)'}
                    </pre>
                  </div>
                  <div className="space-y-2">
                    <p className="text-[12px] font-semibold text-foreground/80">
                      标准错误
                    </p>
                    <pre className="max-h-72 overflow-auto rounded-xl border border-border bg-card p-3 text-[11px] font-mono whitespace-pre-wrap break-words">
                      {stripAnsi(doctorResult.stderr.trim()) || '(空)'}
                    </pre>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* WebSocket诊断开关 */}
          <div className="space-y-4">
            <div className="flex items-center justify-between rounded-2xl border border-border p-5 bg-transparent">
              <div>
                <Label className="text-[14px] font-medium text-foreground">
                  WebSocket 诊断
                </Label>
                <p className="text-[13px] text-muted-foreground mt-1">
                  启用 WebSocket 连接详细日志
                </p>
              </div>
              <Switch
                checked={wsDiagnosticEnabled}
                onCheckedChange={handleWsDiagnosticToggle}
              />
            </div>
          </div>
        </div>
      </div>
    </>
  );
}

/** 更新设置组件 */
function UpdateSection() {
  return (
    <div>
      <h2
        className="text-3xl font-serif text-foreground mb-6 font-normal tracking-tight"
        style={{
          fontFamily: 'Georgia, Cambria, "Times New Roman", Times, serif',
        }}
      >
        更新
      </h2>
      <UpdateSettings />
    </div>
  );
}

/** 关于组件 */
function AboutSection() {
  return (
    <div>
      <h2
        className="text-3xl font-serif text-foreground mb-6 font-normal tracking-tight"
        style={{
          fontFamily: 'Georgia, Cambria, "Times New Roman", Times, serif',
        }}
      >
        关于
      </h2>
      <div className="space-y-3 text-[14px] text-muted-foreground">
        <p>
          <strong className="text-foreground font-semibold">OpenClaw</strong> -
          AI Agent 桌面客户端
        </p>
        <p>基于 OpenClaw 运行时构建</p>
        <div className="flex gap-4 pt-3">
          <Button
            variant="link"
            className="h-auto p-0 text-[14px] text-primary hover:text-primary/80 font-medium"
            onClick={() => window.electron?.openExternal('https://claw-x.com')}
          >
            文档
          </Button>
          <Button
            variant="link"
            className="h-auto p-0 text-[14px] text-primary hover:text-primary/80 font-medium"
            onClick={() =>
              window.electron?.openExternal(
                'https://github.com/ValueCell-ai/YuanX',
              )
            }
          >
            GitHub
          </Button>
          <Button
            variant="link"
            className="h-auto p-0 text-[14px] text-primary hover:text-primary/80 font-medium"
            onClick={() =>
              window.electron?.openExternal(
                'https://icnnp7d0dymg.feishu.cn/wiki/UyfOwQ2cAiJIP6kqUW8cte5Bnlc',
              )
            }
          >
            常见问题
          </Button>
        </div>
      </div>
    </div>
  );
}

/**
 * BasicSettings 主组件
 * 整合所有基础设置模块
 */
export function BasicSettings({ showHeader = false }: BasicSettingsProps) {
  return (
    <div className="flex flex-col -m-6 dark:bg-background h-full min-h-[600px] overflow-hidden">
      <div className="w-full max-w-5xl mx-auto flex flex-col h-full p-10 pt-16">
        {/* 可选的标题头部 */}
        {showHeader && (
          <div className="flex flex-col md:flex-row md:items-start justify-between mb-12 shrink-0 gap-4">
            <div>
              <h1
                className="text-5xl md:text-6xl font-serif text-foreground mb-3 font-normal tracking-tight"
                style={{
                  fontFamily:
                    'Georgia, Cambria, "Times New Roman", Times, serif',
                }}
              >
                设置
              </h1>
              <p className="text-[17px] text-foreground/70 font-medium">
                应用程序配置
              </p>
            </div>
          </div>
        )}

        {/* 主要内容区域 */}
        <div className="flex-1 overflow-y-auto pr-2 pb-10 min-h-0 -mr-2 space-y-12">
          <AppearanceSection />

          <Separator className="bg-border" />

          <GatewaySection />

          <DeveloperSection />

          <Separator className="bg-border" />

          <UpdateSection />

          <Separator className="bg-border" />

          <AboutSection />
        </div>
      </div>
    </div>
  );
}

export default BasicSettings;