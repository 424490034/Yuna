import { Badge } from '../../../../../openclaw/components/ui/badge';
import type { AIKKDiagnosticSnapshot } from '../../../../../../apis/ai/aiKK';

/** 状态徽章类型 */
type StatusBadgeVariant = 'success' | 'warning' | 'destructive' | 'secondary';

/** 详情项 */
interface DetailItem {
  /** 详情标签 */
  label: string;
  /** 详情值 */
  value: string;
}

/** 详情卡片属性 */
interface DetailCardProps {
  /** 卡片标题 */
  title: string;
  /** 状态文案 */
  status: string;
  /** 状态徽章 */
  variant: StatusBadgeVariant;
  /** 详情列表 */
  items: DetailItem[];
}

/** 诊断详情卡片属性 */
interface AIKKDiagnosticDetailCardsProps {
  /** 诊断快照 */
  diagnostic: AIKKDiagnosticSnapshot | null;
}

/** 格式化时间 */
const formatTime = (time: number | null): string => {
  if (!time) {
    return '暂无';
  }
  return new Date(time).toLocaleString();
};

/** 格式化时长 */
const formatDuration = (duration: number | null): string => {
  if (!duration) {
    return '未知';
  }
  const seconds = Math.floor(duration / 1000);
  if (seconds < 60) {
    return `${seconds} 秒`;
  }
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) {
    return `${minutes} 分 ${seconds % 60} 秒`;
  }
  const hours = Math.floor(minutes / 60);
  return `${hours} 小时 ${minutes % 60} 分`;
};

/** 格式化数字 */
const formatNumber = (value: number | null): string => {
  if (value === null) {
    return '未知';
  }
  return String(value);
};

/** 格式化布尔值 */
const formatBoolean = (value: boolean): string => (value ? '是' : '否');

/** 获取 Guardian 徽章 */
const getGuardianVariant = (state: AIKKDiagnosticSnapshot['guardian']['state']): StatusBadgeVariant => {
  if (state === 'healthy') {
    return 'success';
  }
  if (state === 'degraded') {
    return 'warning';
  }
  if (state === 'unresponsive') {
    return 'destructive';
  }
  return 'secondary';
};

/** 获取 Service 徽章 */
const getServiceVariant = (service: AIKKDiagnosticSnapshot['service']): StatusBadgeVariant => {
  if (service.state === 'error') {
    return 'destructive';
  }
  if (service.state === 'starting' || service.state === 'stopping') {
    return 'warning';
  }
  if (service.state === 'running' && service.gatewayReady && service.transportConnected) {
    return 'success';
  }
  return 'secondary';
};

/** 渲染详情行 */
const DetailRow = ({ label, value }: DetailItem) => (
  <div className="flex items-start justify-between gap-3 text-[12px]">
    <span className="text-muted-foreground shrink-0">{label}</span>
    <span className="text-foreground/80 text-right break-all">{value}</span>
  </div>
);

/** 渲染详情卡片 */
const DetailCard = ({ title, status, variant, items }: DetailCardProps) => (
  <div className="rounded-lg border border-border/70 bg-background/60 p-3 space-y-3">
    <div className="flex items-center justify-between gap-2">
      <span className="text-[13px] font-medium text-foreground/80">{title}</span>
      <Badge variant={variant}>{status}</Badge>
    </div>
    <div className="space-y-2">
      {items.map((item) => (
        <DetailRow key={item.label} label={item.label} value={item.value} />
      ))}
    </div>
  </div>
);

/** aiKK 诊断详情卡片 */
export function AIKKDiagnosticDetailCards({ diagnostic }: AIKKDiagnosticDetailCardsProps) {
  if (!diagnostic) {
    return null;
  }

  /** Guardian 诊断 */
  const guardian = diagnostic.guardian;

  /** Service 诊断 */
  const service = diagnostic.service;

  /** Guardian 详情 */
  const guardianItems: DetailItem[] = [
    { label: '连续失败', value: `${guardian.consecutiveFailures} 次` },
    { label: '守护归属', value: guardian.managedBy },
    { label: '执行重启', value: formatNumber(guardian.restartExecutedTotal) },
    { label: '抑制重启', value: formatNumber(guardian.restartSuppressedTotal) },
    { label: '熔断结束', value: formatTime(guardian.restartCircuitOpenUntil) },
    { label: '最近检查', value: formatTime(guardian.lastCheckAt) },
    { label: '最近健康', value: formatTime(guardian.lastHealthyAt) },
    { label: '最近错误', value: guardian.lastError || '暂无' },
    { label: '健康原因', value: guardian.healthReasons.length > 0 ? guardian.healthReasons.join('；') : '暂无' },
  ];

  /** Service 详情 */
  const serviceItems: DetailItem[] = [
    { label: '进程 ID', value: formatNumber(service.pid) },
    { label: '端口', value: formatNumber(service.port) },
    { label: '运行时长', value: formatDuration(service.uptime) },
    { label: '连接时间', value: formatTime(service.connectedAt) },
    { label: '内部就绪', value: formatBoolean(service.gatewayReady) },
    { label: '传输连接', value: formatBoolean(service.transportConnected) },
    { label: 'RPC 路由', value: service.rpcRouter },
    { label: '最近探测', value: formatTime(service.lastProbeAt) },
    { label: '探测成功', value: service.lastProbeOk === null ? '未知' : formatBoolean(service.lastProbeOk) },
    { label: '探测错误', value: service.lastProbeError || '暂无' },
    { label: 'RPC 成功', value: formatTime(service.lastRpcSuccessAt) },
    { label: 'RPC 失败', value: formatTime(service.lastRpcFailureAt) },
    { label: '失败方法', value: service.lastRpcFailureMethod || '暂无' },
    { label: 'Socket 关闭', value: formatTime(service.lastSocketCloseAt) },
    { label: '关闭码', value: formatNumber(service.lastSocketCloseCode) },
    { label: '服务错误', value: service.error || '暂无' },
  ];

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
      <DetailCard
        title="Guardian 守护"
        status={guardian.state}
        variant={getGuardianVariant(guardian.state)}
        items={guardianItems}
      />
      <DetailCard
        title="Service 服务"
        status={service.state}
        variant={getServiceVariant(service)}
        items={serviceItems}
      />
    </div>
  );
}

export default AIKKDiagnosticDetailCards;
