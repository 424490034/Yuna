// info 编码 CLI 工具版本状态卡组件（安装/升级/卸载 + gateway 模式）
// info 差异：无 mise source/applicationStatus 字段（简化），OpenClaw 工具以 gateway 模式渲染（启停 + 仪表盘）
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Button, Progress, Tag, Tooltip } from 'antd';
import {
  ArrowUpOutlined,
  CaretRightOutlined,
  DeleteOutlined,
  DesktopOutlined,
  DownloadOutlined,
  ExclamationCircleOutlined,
  InfoCircleOutlined,
  StopOutlined,
} from '@ant-design/icons';
import { CLI_TOOLS, CUSTOM_TOOL_ICON } from '../../constants/cliTools';
import type { VersionStatus } from '../../types';
import { GatewayCard } from './GatewayCard';
import {
  Actions,
  CardHeader,
  CardWrapper,
  ErrorRow,
  FactBadgeDanger,
  FactBadgeWarning,
  FactHintRow,
  InfoArea,
  InstallingRow,
  InstallingText,
  LaunchBtnWrap,
  NameRow,
  SrOnly,
  ToolIcon,
  ToolName,
  UpToDateBadge,
  UpgradeVersion,
  VersionRow,
  VersionText,
  ViewDetail,
} from './styles';

// info 版本状态卡接口
export interface VersionStatusCardProps {
  // info 工具 ID
  toolId: string;
  // info 工具名称
  toolName: string;
  // info 版本状态
  status: VersionStatus;
  // info 安装回调
  onInstall?: () => void;
  // info 升级回调（携带目标版本；未指定时后端按 latest 升级）
  onUpgrade?: (targetVersion?: string) => void;
  // info 卸载回调
  onRemove?: () => void;
  // info 启动回调
  onLaunch?: () => void;
  // info 停止回调
  onStop?: () => void;
  // info 打开 Web UI 回调（DSH 运行态展示；若无则不渲染该按钮）
  onOpenWebUi?: () => void;
  // info 是否安装中
  isInstalling?: boolean;
  // info 是否升级中
  isUpgrading?: boolean;
  // info 是否可启动（未选择模型时不可启动）
  canLaunch?: boolean;
  // info 是否启动中
  launching?: boolean;
  // info 是否运行中
  running?: boolean;
  // info 是否停止中
  stopping?: boolean;
  // info 启动按钮禁用提示
  launchDisabledHint?: string;
  // info 最近一次安装/升级错误信息
  installError?: string;
  // info 查看错误详情回调（打开 BinaryInstallErrorDialog）
  onShowError?: () => void;
  // info gateway 模式（OpenClaw 工具：不走安装/版本链路，渲染启停 + 仪表盘）
  gatewayMode?: boolean;
  // info gateway 运行中
  gatewayRunning?: boolean;
  // info gateway 忙碌（启动/停止中）
  gatewayBusy?: boolean;
  // info 打开仪表盘回调
  onOpenDashboard?: () => void;
}

/** 编码 CLI 工具版本状态卡组件 */
export function VersionStatusCard({
  toolId,
  toolName,
  status,
  onInstall,
  onUpgrade,
  onRemove,
  onLaunch,
  onStop,
  onOpenWebUi,
  isInstalling = false,
  isUpgrading = false,
  canLaunch = false,
  launching = false,
  running = false,
  stopping = false,
  launchDisabledHint,
  installError,
  onShowError,
  gatewayMode = false,
  gatewayRunning = false,
  gatewayBusy = false,
  onOpenDashboard,
}: VersionStatusCardProps) {
  // info 工具图标组件（按工具 ID 从常量表查找；自定义工具无条目时兜底通用图标）
  const toolIcon = useMemo(
    () => CLI_TOOLS.find((tool) => tool.value === toolId)?.icon ?? CUSTOM_TOOL_ICON,
    [toolId],
  );
  // info 图标组件大写命名，满足 JSX 组件渲染要求
  const IconComponent = toolIcon;
  // info 是否已安装
  const isInstalled = status.installed;
  // info 是否可升级（已安装且有新版）
  const canUpgrade = isInstalled && status.canUpgrade;
  // info 安装/升级忙态
  const busy = isInstalling || isUpgrading;
  // info 安装中模拟进度（本窗口发起；0→90% 封顶）；完成瞬间收尾到 100% 短暂停留，失败复位
  const [installPercent, setInstallPercent] = useState(0);
  // info 安装完成短暂停留标记（成功时进度条走到 100% 后延时消失）
  const [justCompleted, setJustCompleted] = useState(false);
  // info 上一次 busy 值（识别安装/升级从进行到结束的边界）
  const prevBusyRef = useRef(busy);
  // info 最近一次操作模式（完成态文案区分安装/升级）
  const lastOpModeRef = useRef<'install' | 'upgrade'>('install');
  useEffect(() => {
    const prevBusy = prevBusyRef.current;
    prevBusyRef.current = busy;
    if (busy) {
      if (!prevBusy) {
        // info 本次安装/升级开始：记录操作模式并初始化进度
        lastOpModeRef.current = isUpgrading ? 'upgrade' : 'install';
        setInstallPercent(8);
        setJustCompleted(false);
      }
      const timer = setInterval(() => {
        setInstallPercent((prev) =>
          prev >= 90 ? 90 : Math.min(90, prev + 4 + Math.random() * 8),
        );
      }, 1200);
      return () => clearInterval(timer);
    }
    if (prevBusy) {
      if (installError) {
        // info 本次操作失败：进度复位，由错误行展示失败信息
        setInstallPercent(0);
        setJustCompleted(false);
      } else {
        // info 本次操作成功：进度收尾到 100%，短暂停留后复位
        setInstallPercent(100);
        setJustCompleted(true);
        const resetTimer = setTimeout(() => {
          setInstallPercent(0);
          setJustCompleted(false);
        }, 1500);
        return () => clearTimeout(resetTimer);
      }
    }
    return undefined;
  }, [busy, isUpgrading, installError]);
  // info 启动按钮禁用提示文案的锚点 id（aria-describedby 关联读屏文本）
  const launchDisabledHintId = useId();
  // info 启动按钮不可用（未运行且不可启动）
  const launchUnavailable = !running && !canLaunch;
  // info 卸载阻断：conflict 多版本并存或存在依赖者时禁用（阻断文案优先依赖说明）
  const blockRemove = status.applicationFact?.status === 'conflict' || !!status.uninstallBlockReason;
  const removeBlockReason =
    status.uninstallBlockReason ??
    (status.applicationFact?.status === 'conflict' ? '检测到多版本并存，无法安全卸载，请手动清理' : undefined);

  // info gateway 模式（OpenClaw 工具：不走安装/版本链路，渲染启停 + 仪表盘）
  if (gatewayMode) {
    return (
      <GatewayCard
        toolId={toolId}
        toolName={toolName}
        onLaunch={onLaunch}
        onStop={onStop}
        gatewayRunning={gatewayRunning}
        gatewayBusy={gatewayBusy}
        onOpenDashboard={onOpenDashboard}
      />
    );
  }

  // info 展示错误：内存态优先（本次操作实时失败），否则取后端持久化的 installError（重启后仍可见）
  const displayError = installError ?? status.installError;
  // info 后台安装中：非本窗口发起但后端仍处于 installing/updating（如上次请求超时遗留），提供重试入口修正状态
  const backgroundInstalling =
    !busy && (status.installStatus === 'installing' || status.installStatus === 'updating');

  return (
    <CardWrapper>
      <CardHeader>
        <ToolIcon>{IconComponent ? <IconComponent /> : null}</ToolIcon>
        <InfoArea>
          <NameRow>
            <ToolName>{toolName}</ToolName>
            {status.isSystemInstalled && (
              // info 系统已有安装标签（只读：不升级/不卸载，title 说明来源）
              <Tag color="default" title="系统 PATH 已有安装，由系统管理版本">
                系统
              </Tag>
            )}
            {isInstalled && !canUpgrade && !status.isSystemInstalled && !displayError && (
              <UpToDateBadge>已是最新</UpToDateBadge>
            )}
            {status.applicationFact?.status === 'broken' && (
              // info 安装异常徽标（应用事实：安装残留/二进制损坏）
              <FactBadgeWarning>安装异常</FactBadgeWarning>
            )}
            {status.applicationFact?.status === 'conflict' && (
              // info 多版本并存徽标（应用事实：多版本残留，需手动清理）
              <FactBadgeDanger>多版本并存</FactBadgeDanger>
            )}
          </NameRow>
          <VersionRow>
            {status.isSystemInstalled ? (
              // info 系统安装：不展示托管版本号，仅提示来源
              <span>已安装（系统）</span>
            ) : isInstalled ? (
              // info 已安装：展示当前版本号
              status.current && <VersionText>v{status.current}</VersionText>
            ) : (
              // info 未安装：展示最新版本号
              status.latest && (
                <>
                  <span>最新版本</span>
                  <VersionText>v{status.latest}</VersionText>
                </>
              )
            )}
            {canUpgrade && (
              // info 可升级：展示可升级版本号
              <UpgradeVersion>
                <ArrowUpOutlined />
                v{status.latest}
              </UpgradeVersion>
            )}
          </VersionRow>
        </InfoArea>
        <Actions>
          {isInstalled && canUpgrade && (
            // info 升级按钮（仅已安装且可升级时展示；携带面板展示的 latest 目标版本，对齐 cherry 升级链路）
            <Button
              size="small"
              icon={<ArrowUpOutlined />}
              onClick={() => onUpgrade?.(status.latest ?? undefined)}
              disabled={busy}
            >
              {isUpgrading ? '升级中' : '升级'}
            </Button>
          )}
          {isInstalled && launchUnavailable && launchDisabledHint && (
            // info 启动不可用原因提示 icon（hover 展示；位于删除按钮左侧）
            <Tooltip title={launchDisabledHint}>
              <Button
                type="text"
                size="small"
                icon={<InfoCircleOutlined />}
                aria-label={`启动提示：${launchDisabledHint}`}
              />
            </Tooltip>
          )}
          {isInstalled && onRemove && !status.isSystemInstalled && (
            // info 卸载按钮（系统安装不受托管，不渲染；阻断时禁用并展示 tooltip 说明）
            <Tooltip title={blockRemove ? removeBlockReason : undefined}>
              <Button
                type="text"
                size="small"
                danger
                icon={<DeleteOutlined />}
                onClick={onRemove}
                disabled={busy || blockRemove}
                aria-label={`卸载 ${toolName}`}
                title={blockRemove ? removeBlockReason : `卸载 ${toolName}`}
              />
            </Tooltip>
          )}
          {isInstalled && (
            // info 启动/停止按钮（不可启动时置灰；disabled 按钮外层包裹 span，使 tooltip 可 hover 触发）
            <Tooltip title={launchUnavailable && launchDisabledHint ? launchDisabledHint : undefined}>
              <LaunchBtnWrap>
                <Button
                  size="small"
                  type={running ? 'default' : 'primary'}
                  icon={running ? <StopOutlined /> : <CaretRightOutlined />}
                  onClick={running ? onStop : onLaunch}
                  loading={running ? stopping : launching}
                  disabled={busy || launchUnavailable}
                >
                  {running ? '停止' : '启动'}
                </Button>
              </LaunchBtnWrap>
            </Tooltip>
          )}
          {launchUnavailable && launchDisabledHint && (
            // info 屏幕阅读器提示文案（视觉隐藏，读屏可读）
            <SrOnly id={launchDisabledHintId}>{launchDisabledHint}</SrOnly>
          )}
          {isInstalled && running && onOpenWebUi && (
            // info 打开 Web UI 按钮（DSH 运行态）
            <Button size="small" icon={<DesktopOutlined />} onClick={onOpenWebUi}>
              打开 Web UI
            </Button>
          )}
          {!isInstalled && !backgroundInstalling && (
            // info 安装/重试按钮（未安装或安装失败时展示；失败后文案为重试）
            <Button
              type="primary"
              size="small"
              icon={<DownloadOutlined />}
              onClick={onInstall}
              loading={isInstalling}
              disabled={isUpgrading}
            >
              {displayError ? '重试' : '安装'}
            </Button>
          )}
          {backgroundInstalling && (
            // info 后台安装中重试按钮（后端 installing/updating 残留时提供；重试经后端互斥锁排队修正状态）
            <Button
              type="primary"
              size="small"
              icon={<DownloadOutlined />}
              onClick={onInstall}
            >
              重试
            </Button>
          )}
        </Actions>
      </CardHeader>
      {isInstalling && (
        // info 本窗口安装中：模拟进度条 + 提示文案
        <InstallingRow>
          <Progress percent={Math.round(installPercent)} status="active" size="small" />
          <InstallingText>正在安装，请稍候…</InstallingText>
        </InstallingRow>
      )}
      {isUpgrading && (
        // info 本窗口升级中：模拟进度条 + 提示文案
        <InstallingRow>
          <Progress percent={Math.round(installPercent)} status="active" size="small" />
          <InstallingText>正在升级，请稍候…</InstallingText>
        </InstallingRow>
      )}
      {justCompleted && (
        // info 本次安装/升级成功收尾：进度条走到 100%，短暂展示完成文案后消失
        <InstallingRow>
          <Progress percent={100} status="success" size="small" />
          <InstallingText>
            {lastOpModeRef.current === 'upgrade' ? '升级完成' : '安装完成'}
          </InstallingText>
        </InstallingRow>
      )}
      {backgroundInstalling && (
        // info 后台安装/升级中：活动条纹进度条（无明确百分比），提示任务仍在进行并提供重试
        <InstallingRow>
          <Progress percent={100} status="active" showInfo={false} size="small" />
          <InstallingText>
            {status.installStatus === 'updating'
              ? '检测到后台升级任务，请稍候或点击重试…'
              : '检测到后台安装任务，请稍候或点击重试…'}
          </InstallingText>
        </InstallingRow>
      )}
      {displayError && !busy && (
        // info 安装失败提示（点击打开完整错误详情；内容来自后端持久化失败原因）
        <ErrorRow onClick={onShowError} title="查看完整错误详情">
          <ExclamationCircleOutlined /> 安装失败：{displayError}
          <ViewDetail>查看详情</ViewDetail>
        </ErrorRow>
      )}
      {status.applicationFact?.status === 'broken' && (
        // info 安装异常提示（应用事实：安装残留，建议重装恢复完整功能）
        <FactHintRow>检测到安装残留，建议重装以恢复完整功能</FactHintRow>
      )}
      {status.applicationFact?.status === 'conflict' && (
        // info 多版本并存提示（应用事实：需手动清理）
        <FactHintRow $danger>检测到多版本并存，请手动清理</FactHintRow>
      )}
    </CardWrapper>
  );
}
