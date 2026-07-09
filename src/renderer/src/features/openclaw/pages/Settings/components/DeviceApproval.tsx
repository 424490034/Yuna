/**
 * 设备审批组件
 * 展示待审批设备列表和已配对设备列表，支持刷新和批准操作
 */
import { useState, useCallback, useEffect } from 'react';
import {
  ReloadOutlined,
  CheckOutlined,
  CloseOutlined,
  DesktopOutlined,
  ClockCircleOutlined,
  ExclamationCircleOutlined,
  CheckCircleOutlined,
  LoadingOutlined,
  SafetyOutlined,
  LockOutlined,
  UnlockOutlined,
} from '@ant-design/icons';
import { Tabs, Switch, Tooltip } from 'antd';
import { Button } from '../../../components/ui/button';
import { Badge } from '../../../components/ui/badge';
import { useMessage } from '../../../../../hooks/useMessage';
import {
  useDeviceList,
  useDeviceApprove,
  useDeviceReject,
  useExecSecurityGet,
  useExecSecuritySet,
} from '../../../apis/device';
import { useGatewayRestart } from '../../../apis/gateway';
import { safeFormatDate } from '../../../lib/utils';
import type { PendingDevice, PairedDevice } from '../../../types/device';
import type { ExecSecurityLevel } from '../../../apis/device';

/** 设备卡片组件属性 */
interface DeviceCardProps {
  /** 设备信息 */
  device: PendingDevice;
  /** 审批中的设备ID */
  approvingId: string | null;
  /** 批准回调 */
  onApprove: (requestId: string) => void;
  /** 拒绝回调 */
  onReject: (requestId: string) => void;
}

/** 已配对设备卡片组件属性 */
interface PairedDeviceCardProps {
  /** 设备信息 */
  device: PairedDevice;
}

/**
 * 格式化时间戳为相对时间
 * @param ts 时间戳
 * @returns 相对时间字符串
 */
function formatTimeAgo(ts: number): string {
  if (!ts) return '未知';
  const now = Date.now();
  const diff = now - ts;
  const seconds = Math.floor(diff / 1000);
  const minutes = Math.floor(seconds / 60);
  const hours = Math.floor(minutes / 60);
  const days = Math.floor(hours / 24);

  if (days > 0) return `${days}天前`;
  if (hours > 0) return `${hours}小时前`;
  if (minutes > 0) return `${minutes}分钟前`;
  return '刚刚';
}

/**
 * 格式化时间戳为日期字符串
 * @param ts 时间戳
 * @returns 日期字符串
 */
function formatDate(ts: number): string {
  return safeFormatDate(ts, '未知', (d) =>
    d.toLocaleString('zh-CN', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    }),
  );
}

/**
 * 获取设备角色标签
 * @param role 角色名称
 * @returns 中文标签
 */
function getRoleLabel(role?: string): string {
  const labels: Record<string, string> = {
    browser: '浏览器',
    node: 'Node.js',
    cli: '命令行',
    desktop: '桌面端',
    mobile: '移动端',
  };
  if (!role) return '未知';
  return labels[role] || role;
}

/**
 * 获取权限范围标签
 * @param scopes 权限范围列表
 * @returns 权限范围字符串
 */
function getScopesLabel(scopes?: string[]): string {
  if (!scopes || scopes.length === 0) return '';
  return scopes.join(', ');
}

/**
 * 获取客户端模式标签
 * @param clientMode 客户端模式
 * @returns 中文标签
 */
function getClientModeLabel(clientMode?: string): string {
  const labels: Record<string, string> = {
    ui: '桌面UI',
    webchat: '网页聊天',
    backend: '后端服务',
    cli: '命令行',
  };
  if (!clientMode) return '';
  return labels[clientMode] || clientMode;
}

/**
 * 待审批设备卡片组件
 */
function PendingDeviceCard({
  device,
  approvingId,
  onApprove,
  onReject,
}: DeviceCardProps) {
  const isApproving = approvingId === device.requestId;
  /** 是否正在拒绝 */
  const isRejecting = approvingId === `reject:${device.requestId}`;

  return (
    <div className="rounded-2xl border border-border bg-card p-6 hover:border-primary/30 transition-all">
      <div className="flex items-start justify-between gap-4">
        {/* 左侧：设备信息 */}
        <div className="flex items-start gap-4 flex-1 min-w-0">
          {/* 设备图标 */}
          <div className="shrink-0 w-12 h-12 rounded-xl bg-yellow-500/10 flex items-center justify-center">
            <DesktopOutlined className="text-xl text-yellow-500" />
          </div>

          {/* 设备详情 */}
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2 mb-2 flex-wrap">
              <h3 className="text-base font-medium text-foreground truncate">
                {device.displayName || device.deviceId}
              </h3>
              <Badge
                variant="secondary"
                className="rounded-full bg-yellow-500/10 text-yellow-600 dark:text-yellow-400 border-yellow-500/20 text-xs"
              >
                待审批
              </Badge>
              {device.isRepair && (
                <Badge variant="outline" className="rounded-full text-xs">
                  修复请求
                </Badge>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted-foreground">
              <span className="flex items-center gap-1">
                <DesktopOutlined style={{ fontSize: 12 }} />
                {getRoleLabel(device.role)}
              </span>
              {device.remoteIp && <span>IP: {device.remoteIp}</span>}
              {device.ts && (
                <span className="flex items-center gap-1">
                  <ClockCircleOutlined style={{ fontSize: 12 }} />
                  {formatTimeAgo(device.ts)}
                </span>
              )}
            </div>

            {device.scopes && device.scopes.length > 0 && (
              <div className="mt-2 text-xs text-muted-foreground">
                权限范围: {getScopesLabel(device.scopes)}
              </div>
            )}

            {/* 显示请求ID */}
            <div className="mt-1 text-xs text-muted-foreground/60 font-mono truncate">
              ID: {device.requestId}
            </div>
          </div>
        </div>

        {/* 右侧：操作按钮 */}
        <div className="shrink-0 flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => onReject(device.requestId)}
            disabled={isApproving || isRejecting}
            className="rounded-full h-9 px-5"
          >
            {isRejecting ? (
              <>
                <LoadingOutlined style={{ fontSize: 14, marginRight: 6 }} />
                拒绝中...
              </>
            ) : (
              <>
                <CloseOutlined style={{ fontSize: 14, marginRight: 6 }} />
                拒绝
              </>
            )}
          </Button>
          <Button
            variant="default"
            size="sm"
            onClick={() => onApprove(device.requestId)}
            disabled={isApproving || isRejecting}
            className="rounded-full h-9 px-5"
          >
            {isApproving ? (
              <>
                <LoadingOutlined style={{ fontSize: 14, marginRight: 6 }} />
                批准中...
              </>
            ) : (
              <>
                <CheckOutlined style={{ fontSize: 14, marginRight: 6 }} />
                批准
              </>
            )}
          </Button>
        </div>
      </div>
    </div>
  );
}

/**
 * 已配对设备卡片组件
 */
function PairedDeviceCard({ device }: PairedDeviceCardProps) {
  /** 获取活跃令牌数量 */
  const activeTokenCount = device.tokens
    ? Object.values(device.tokens).filter((t) => !t.revokedAtMs).length
    : 0;

  return (
    <div className="rounded-2xl border border-border bg-card p-6 hover:border-primary/30 transition-all">
      <div className="flex items-start gap-4">
        {/* 设备图标 */}
        <div className="shrink-0 w-12 h-12 rounded-xl bg-green-500/10 flex items-center justify-center">
          <SafetyOutlined className="text-xl text-green-500" />
        </div>

        {/* 设备详情 */}
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 mb-2 flex-wrap">
            <h3 className="text-base font-medium text-foreground truncate">
              {device.displayName || device.deviceId}
            </h3>
            <Badge
              variant="secondary"
              className="rounded-full bg-green-500/10 text-green-600 dark:text-green-400 border-green-500/20 text-xs"
            >
              已配对
            </Badge>
            {device.clientMode && (
              <Badge variant="outline" className="rounded-full text-xs">
                {getClientModeLabel(device.clientMode)}
              </Badge>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted-foreground">
            {device.roles && device.roles.length > 0 && (
              <span>角色: {device.roles.join(', ')}</span>
            )}
            {device.platform && <span>平台: {device.platform}</span>}
            {activeTokenCount > 0 && <span>活跃令牌: {activeTokenCount}</span>}
          </div>

          {/* 权限范围 */}
          {device.scopes && device.scopes.length > 0 && (
            <div className="mt-2 text-xs text-muted-foreground">
              权限范围: {getScopesLabel(device.scopes)}
            </div>
          )}

          {/* 时间信息 */}
          <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground/60">
            {device.createdAtMs && (
              <span>创建: {formatDate(device.createdAtMs)}</span>
            )}
            {device.approvedAtMs && (
              <span>批准: {formatDate(device.approvedAtMs)}</span>
            )}
          </div>

          {/* 设备ID */}
          <div className="mt-1 text-xs text-muted-foreground/60 font-mono truncate">
            ID: {device.deviceId}
          </div>
        </div>
      </div>
    </div>
  );
}

/** 加载状态组件 */
function LoadingState() {
  return (
    <div className="flex flex-col items-center justify-center py-20">
      <LoadingOutlined className="text-3xl text-primary animate-spin" />
      <p className="mt-4 text-sm text-muted-foreground">正在加载设备列表...</p>
    </div>
  );
}

/** 空状态组件 */
function EmptyState({ type }: { type: 'pending' | 'paired' }) {
  return (
    <div className="flex flex-col items-center justify-center py-16">
      <div
        className={`w-16 h-16 rounded-full flex items-center justify-center mb-4 ${
          type === 'pending' ? 'bg-green-500/10' : 'bg-muted'
        }`}
      >
        {type === 'pending' ? (
          <CheckCircleOutlined className="text-3xl text-green-500" />
        ) : (
          <DesktopOutlined className="text-3xl text-muted-foreground" />
        )}
      </div>
      <h3 className="text-lg font-medium text-foreground mb-2">
        {type === 'pending' ? '暂无待审批设备' : '暂无已配对设备'}
      </h3>
      <p className="text-sm text-muted-foreground text-center max-w-sm">
        {type === 'pending'
          ? '所有设备连接请求已处理完毕，新设备连接时会出现在这里'
          : '已批准的设备会显示在这里'}
      </p>
    </div>
  );
}

/** 错误状态组件属性 */
interface ErrorStateProps {
  /** 错误信息 */
  error: string;
  /** 重试回调 */
  onRetry: () => void;
}

/** 错误状态组件 */
function ErrorState({ error, onRetry }: ErrorStateProps) {
  return (
    <div className="flex flex-col items-center justify-center py-16">
      <div className="w-16 h-16 rounded-full bg-red-500/10 flex items-center justify-center mb-4">
        <ExclamationCircleOutlined className="text-3xl text-red-500" />
      </div>
      <h3 className="text-lg font-medium text-foreground mb-2">加载失败</h3>
      <p className="text-sm text-muted-foreground text-center max-w-sm mb-4">
        {error}
      </p>
      <Button
        variant="outline"
        size="sm"
        onClick={onRetry}
        className="rounded-full h-9 px-5"
      >
        <ReloadOutlined style={{ fontSize: 14, marginRight: 6 }} />
        重试
      </Button>
    </div>
  );
}

/**
 * 设备审批主组件
 */
export function DeviceApproval() {
  const { success: showSuccess, error: showError } = useMessage();

  /** 待审批设备列表 */
  const [pendingDevices, setPendingDevices] = useState<PendingDevice[]>([]);
  /** 已配对设备列表 */
  const [pairedDevices, setPairedDevices] = useState<PairedDevice[]>([]);
  /** 错误信息 */
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  /** 审批中的设备ID */
  const [approvingId, setApprovingId] = useState<string | null>(null);
  /** Exec security 配置状态 */
  const [execSecurity, setExecSecurity] =
    useState<ExecSecurityLevel>('allowlist');
  /** 切换 security 中的加载状态 */
  const [switchingSecurity, setSwitchingSecurity] = useState(false);

  /** 设备列表API - useRequest 返回 [response, fetch, cancel] */
  const [deviceListResponse, fetchDeviceList] = useDeviceList();
  /** 设备审批API */
  const [approveResponse, approveDevice] = useDeviceApprove();
  /** 设备拒绝 API */
  const [rejectResponse, rejectDevice] = useDeviceReject();
  /** Exec security 获取 API */
  const [execSecurityGetResponse, fetchExecSecurity] = useExecSecurityGet();
  /** Exec security 设置 API */
  const [execSecuritySetResponse, setExecSecurityApi] = useExecSecuritySet();
  /** Gateway 重启 API */
  const [gatewayRestartResponse, restartGateway] = useGatewayRestart();

  /**
   * 刷新设备列表
   */
  const handleRefresh = useCallback(() => {
    setErrorMessage(null);
    fetchDeviceList();
  }, [fetchDeviceList]);

  /**
   * 批准设备
   * @param requestId 请求ID
   */
  const handleApprove = useCallback(
    (requestId: string) => {
      setApprovingId(requestId);
      approveDevice({ data: { requestId } });
    },
    [approveDevice],
  );

  /**
   * 拒绝设备
   * @param requestId 请求ID
   */
  const handleReject = useCallback(
    (requestId: string) => {
      setApprovingId(`reject:${requestId}`);
      rejectDevice({ data: { requestId } });
    },
    [rejectDevice],
  );

  /**
   * 处理设备列表响应
   */
  useEffect(() => {
    // 处理加载状态
    if (deviceListResponse.loading) {
      return;
    }

    // 处理错误
    if (deviceListResponse.error) {
      setErrorMessage(String(deviceListResponse.error));
      setPendingDevices([]);
      setPairedDevices([]);
      return;
    }

    // 处理成功响应
    if (deviceListResponse.data) {
      const data = deviceListResponse.data;
      if (data.success && data.data) {
        setPendingDevices(data.data.pending || []);
        setPairedDevices(data.data.paired || []);
        setErrorMessage(null);
      } else {
        setErrorMessage(data.error || '获取设备列表失败');
        setPendingDevices([]);
        setPairedDevices([]);
      }
    }
  }, [deviceListResponse]);

  /**
   * 处理审批响应
   */
  useEffect(() => {
    if (!approvingId) return;

    // 审批完成
    if (!approveResponse.loading && approveResponse.data) {
      const data = approveResponse.data;
      if (data.success) {
        showSuccess('设备已批准成功');
        // 从待审批列表移除，添加到已配对列表
        setPendingDevices((prev) =>
          prev.filter((d) => d.requestId !== approvingId),
        );
        if (data.device) {
          setPairedDevices((prev) => [data.device!, ...prev]);
        }
      } else {
        showError(data.error || '批准失败');
      }
      setApprovingId(null);
    }

    // 审批出错
    if (approveResponse.error) {
      showError(String(approveResponse.error));
      setApprovingId(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [approveResponse, approvingId]);

  /**
   * 处理拒绝响应
   */
  useEffect(() => {
    if (!approvingId?.startsWith('reject:')) return;

    if (!rejectResponse.loading && rejectResponse.data) {
      const data = rejectResponse.data;
      if (data.success) {
        showSuccess('设备请求已拒绝');
        setPendingDevices((prev) =>
          prev.filter((d) => `reject:${d.requestId}` !== approvingId),
        );
      } else {
        showError(data.error || '拒绝失败');
      }
      setApprovingId(null);
    }

    if (rejectResponse.error) {
      showError(String(rejectResponse.error));
      setApprovingId(null);
    }
  }, [approvingId, rejectResponse, showError, showSuccess]);

  /**
   * 获取 exec security 配置
   */
  useEffect(() => {
    fetchExecSecurity();
  }, [fetchExecSecurity]);
  /**
   * 处理 exec security 获取响应
   */
  useEffect(() => {
    if (execSecurityGetResponse.loading) {
      return;
    }
    if (execSecurityGetResponse.data) {
      const data = execSecurityGetResponse.data;
      if (data.success && data.security) {
        setExecSecurity(data.security);
      }
    }
  }, [execSecurityGetResponse]);
  /**
   * 处理 exec security 设置响应
   */
  useEffect(() => {
    if (!switchingSecurity) return;
    if (execSecuritySetResponse.loading) {
      return;
    }
    // 处理 HTTP 错误（如 api 不支持请求方式）
    if (execSecuritySetResponse.error) {
      showError(String(execSecuritySetResponse.error));
      setSwitchingSecurity(false);
      return;
    }
    if (execSecuritySetResponse.data) {
      const data = execSecuritySetResponse.data;
      if (data.success) {
        showSuccess('执行权限已更新,请等待重启');
        // 重启 Gateway 使配置生效
        restartGateway();
      } else {
        showError(data.error || '更新失败');
      }
      setSwitchingSecurity(false);
    }
  }, [
    execSecuritySetResponse,
    showSuccess,
    showError,
    restartGateway,
    switchingSecurity,
  ]);
  /**
   * 处理 Gateway 重启响应
   */
  useEffect(() => {
    if (gatewayRestartResponse.loading) {
      return;
    }
    if (gatewayRestartResponse.data) {
      showSuccess('Gateway 已重启');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gatewayRestartResponse]);
  /**
   * 切换 exec security 配置
   * @param security 新的安全级别
   */
  const handleSecurityChange = useCallback(
    (security: ExecSecurityLevel) => {
      setSwitchingSecurity(true);
      setExecSecurityApi({ data: { security } });
    },
    [setExecSecurityApi],
  );
  /**
   * 组件挂载时加载数据
   */
  useEffect(() => {
    handleRefresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** 加载状态 */
  const loading = deviceListResponse.loading;

  /** Tab 配置 */
  const tabItems = [
    {
      key: 'pending',
      label: (
        <span className="flex items-center gap-2">
          待审批
          {pendingDevices.length > 0 && (
            <Badge
              variant="secondary"
              className="rounded-full h-5 px-2 text-xs"
            >
              {pendingDevices.length}
            </Badge>
          )}
        </span>
      ),
      children: loading ? (
        <LoadingState />
      ) : errorMessage ? (
        <ErrorState error={errorMessage} onRetry={handleRefresh} />
      ) : pendingDevices.length === 0 ? (
        <EmptyState type="pending" />
      ) : (
        <div className="space-y-4">
          {pendingDevices.map((device) => (
            <PendingDeviceCard
              key={device.requestId}
              device={device}
              approvingId={approvingId}
              onApprove={handleApprove}
              onReject={handleReject}
            />
          ))}
        </div>
      ),
    },
    {
      key: 'paired',
      label: (
        <span className="flex items-center gap-2">
          已配对
          {pairedDevices.length > 0 && (
            <Badge
              variant="secondary"
              className="rounded-full h-5 px-2 text-xs"
            >
              {pairedDevices.length}
            </Badge>
          )}
        </span>
      ),
      children: loading ? (
        <LoadingState />
      ) : errorMessage ? (
        <ErrorState error={errorMessage} onRetry={handleRefresh} />
      ) : pairedDevices.length === 0 ? (
        <EmptyState type="paired" />
      ) : (
        <div className="space-y-4">
          {pairedDevices.map((device) => (
            <PairedDeviceCard key={device.deviceId} device={device} />
          ))}
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-8">
      {/* 标题区域 */}
      <div className="flex items-center justify-between">
        <div>
          <h2
            className="text-3xl font-serif text-foreground mb-2 font-normal tracking-tight"
            style={{
              fontFamily: 'Georgia, Cambria, "Times New Roman", Times, serif',
            }}
          >
            设备审批
          </h2>
          <p className="text-[15px] text-foreground/70 font-medium">
            管理设备配对请求和已授权设备
          </p>
        </div>
        <div className="flex items-center gap-3">
          {/* Exec Security 切换按钮 */}
          <Tooltip
            title={
              execSecurity === 'full'
                ? '当前: 完全放行模式 - 所有命令自动执行'
                : execSecurity === 'allowlist'
                  ? '当前: 白名单模式 - 仅允许白名单中的命令'
                  : '当前: 拒绝模式 - 所有命令被拒绝'
            }
          >
            <div className="flex items-center gap-2 px-3 py-2 rounded-lg bg-muted/50">
              {execSecurity === 'full' ? (
                <UnlockOutlined className="text-base text-green-500" />
              ) : (
                <LockOutlined className="text-base text-orange-500" />
              )}
              <span className="text-sm font-medium">
                {execSecurity === 'full' ? '完全放行' : '权限控制'}
              </span>
              <Switch
                checked={execSecurity === 'full'}
                onChange={(checked) =>
                  handleSecurityChange(checked ? 'full' : 'allowlist')
                }
                loading={switchingSecurity}
                size="small"
              />
              {switchingSecurity && (
                <LoadingOutlined className="text-xs animate-spin" />
              )}
            </div>
          </Tooltip>
          {/* 刷新按钮 */}
          <Button
            variant="outline"
            size="sm"
            onClick={handleRefresh}
            disabled={loading}
            className="rounded-full h-9 px-4"
          >
            <ReloadOutlined
              style={{ fontSize: 14, marginRight: 6 }}
              className={loading ? 'animate-spin' : ''}
            />
            刷新
          </Button>
        </div>
      </div>

      {/* Tab 切换区域 */}
      <Tabs defaultActiveKey="pending" items={tabItems} />
    </div>
  );
}

export default DeviceApproval;
