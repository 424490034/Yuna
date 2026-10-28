// info 编码 CLI 内容面板组件（版本状态卡 + 供应商配置列表 + 安装错误详情对话框）
// info 差异：供应商管理位于 OpenClaw 应用内，添加供应商入口以提示引导（无跳转通道）
import { useCallback, useEffect, useState } from 'react';
import styled from 'styled-components';
import { Alert, Button, Input, Popover, message } from 'antd';
import {
  PlusOutlined,
  QuestionCircleOutlined,
  SearchOutlined,
  SettingOutlined,
} from '@ant-design/icons';
import { Color } from '../../../../../styles/Color';
import { FontSize } from '../../../../../styles/FontSize';
import { FontWeight } from '../../../../../styles/FontWeight';
import type { CliProviderConfig } from '../../../../../../../shared/types/codeCli';
import type { ProviderAccount } from '../../../../openclaw/lib/providers';
import type { CodeToolMeta, VersionStatus } from '../types';
import { CLI_TOOL_PROTOCOL_REQUIREMENT } from '../constants/cliTools';
import { BinaryInstallErrorDialog } from './BinaryInstallErrorDialog';
import { ConfigList } from './ConfigList';
import { InstallSettingsDialog } from './InstallSettingsDialog';
import { ProviderSourceNotice } from './ProviderSourceNotice';
import { VersionStatusCard } from './VersionStatusCard';
import { CustomToolManager } from './CustomToolManager';

// info 内容面板接口
export interface CodeCliContentPanelProps {
  // info 当前选中的 CLI 工具
  selectedCliTool: string;
  // info 当前工具元信息（名称/图标）
  activeMeta: CodeToolMeta;
  // info 当前工具版本状态
  versionStatus: VersionStatus;
  // info 版本卡行为开关（启动/运行态；OpenClaw 走 gateway 模式）
  versionCard: {
    visible: boolean;
    canLaunch: boolean;
    launching: boolean;
    running: boolean;
    stopping: boolean;
    // info gateway 模式（OpenClaw：启停 + 仪表盘）
    gatewayMode?: boolean;
    gatewayRunning?: boolean;
    gatewayBusy?: boolean;
    onOpenDashboard?: () => void;
    // info 打开 Web UI（DSH 运行态展示入口）
    onOpenWebUi?: () => void;
  };
  // info 安装中的工具集合
  installingTools: Set<string>;
  // info 升级中的工具集合
  upgradingTools: Set<string>;
  // info 最近一次安装/升级错误
  installError?: string;
  // info 供应商区域状态（provider-less 提示）
  providerState: {
    providerless: boolean;
  };
  // info 当前工具支持的供应商列表（已过滤 + 排序）
  supportedProviders: ProviderAccount[];
  // info 当前工具 provider 配置表
  providerConfigs: Record<string, CliProviderConfig>;
  // info 当前启用的 provider id
  currentProviderId: string | null;
  // info 当前启用的模型名
  currentProviderModelName?: string;
  // info 解析供应商/模型展示名称
  resolveProviderMeta: (
    provider: ProviderAccount,
    cfg?: CliProviderConfig,
  ) => { providerName: string; modelName?: string };
  // info 安装回调
  onInstall: () => void;
  // info 升级回调（携带目标版本；未指定时后端按 latest 升级）
  onUpgrade: (targetVersion?: string) => void;
  // info 卸载回调
  onRemove?: () => void;
  // info 启动回调
  onLaunch: () => void;
  // info 停止回调
  onStop: () => void;
  // info 配置回调
  onConfigure: (provider: ProviderAccount) => void;
  // info 启用/停用回调
  onToggleCurrent: (provider: ProviderAccount) => void;
  // info 排序回调
  onReorder: (nextProviders: ProviderAccount[]) => void | Promise<void>;
  // info 正在启用/停用的 provider id（对应行按钮展示 loading）
  togglingProviderId?: string | null;
  // info 连接对账不一致警示数据（null 不展示警示条）
  connectionMismatch?: { currentModel: string; onDiskModel: string | null } | null;
  // info Claude own-login 登录状态（null 未探测/不适用，行内 Tag 展示）
  claudeLoginStatus?: boolean | null;
  // info own-login 去登录回调（拉起终端执行 CLI 登录流）
  onLogin?: () => void;
  // info 自定义工具增删改完成回调（联动侧栏刷新；可选，无副作用）
  onCustomToolsChanged?: () => void;
  // info 供应商数据源加载中（yuna settings 平台桥）
  providerSourceLoading?: boolean;
  // info 供应商数据源加载失败信息
  providerSourceError?: string | null;
  // info 供应商数据源重试回调
  onRetryProviderSource?: () => void;
}

// info 内容面板滚动容器
const PanelWrapper = styled.div`
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 16px 28px;
`;

// info 内容最大宽度容器
const Inner = styled.div`
  display: flex;
  flex-direction: column;
  gap: 24px;
  max-width: 680px;
  margin: 0 auto;
`;

// info 供应商区域
const ProviderSection = styled.div``;

// info 供应商标题行（标题 + 搜索框）
const SectionHeader = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 16px;
`;

// info 供应商标题
const SectionTitle = styled.h2`
  margin: 0;
  font-size: ${FontSize.Medium};
  font-weight: ${FontWeight.Medium};
  color: ${Color.TextColor};
`;

// info 供应商标题行（标题 + 功能提示图标 横向组合）
const SectionTitleWrap = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
`;

// info 供应商功能提示图标（hover 展示说明 popover）
const ProviderHintIcon = styled.span`
  display: inline-flex;
  align-items: center;
  font-size: ${FontSize.Medium};
  color: ${Color.TextSecondary};
  cursor: help;
`;

// info 供应商功能 popover 内容容器（数字排列功能与优缺点说明）
const ProviderPopover = styled.div`
  max-width: 340px;
  font-size: ${FontSize.Small};
  color: ${Color.TextSecondary};
  line-height: 1.7;
  p {
    margin: 0 0 8px;
  }
  ol {
    margin: 0;
    padding-left: 18px;
  }
  ul {
    margin: 2px 0 0;
    padding-left: 16px;
  }
`;

// info 搜索输入框
const SearchInput = styled(Input)`
  width: 200px;
`;

// info 连接对账不一致警示条（常驻顶部，styled 替代内联样式）
const ConnectionAlert = styled(Alert)`
  margin-bottom: 16px;
`;

// info provider-less 提示
const ProviderlessHint = styled.div`
  padding: 16px 20px;
  border-radius: 10px;
  font-size: ${FontSize.Small};
  color: ${Color.TextSecondary};
  background: ${Color.PrimaryLight};
`;

// info 添加供应商入口按钮（虚线样式；与列表保持上间距形成分区）
const AddProviderButton = styled(Button)`
  width: 100%;
  height: 44px;
  margin-top: 16px;
  border-style: dashed;
  border-radius: 12px;
  color: ${Color.TextSecondary};
`;

// info 下载源设置入口条（全局影响所有 CLI 安装下载，独立于当前选中工具）
const InstallSettingsBar = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 12px 16px;
  border-radius: 10px;
  background: ${Color.Background};
`;

// info 下载源设置说明区
const InstallSettingsText = styled.div`
  display: flex;
  flex-direction: column;
  gap: 4px;
`;

// info 下载源设置标题
const InstallSettingsTitle = styled.div`
  font-size: ${FontSize.Medium};
  font-weight: ${FontWeight.Medium};
  color: ${Color.TextColor};
`;

// info 下载源设置描述
const InstallSettingsDesc = styled.div`
  font-size: ${FontSize.XSmall};
  color: ${Color.TextSecondary};
`;

// info 模型供应商 / 本地 API 网关功能说明（数字排列功能点与优缺点）
const PROVIDER_INTRO_CONTENT = (
  <ProviderPopover>
    <p>为当前工具选择提供模型的供应商，启动前需启用一个供应商并选择模型。</p>
    <ol>
      <li>
        真实供应商：直连所选供应商的模型服务
        <ul>
          <li>优点：直连延迟低，配置直观</li>
          <li>缺点：API Key 需写入 CLI 配置文件</li>
        </ul>
      </li>
      <li>
        本地 API 网关：请求经本机网关按供应商协议转换后回源
        <ul>
          <li>优点：真实 Key 不落盘更安全；协议转换后任意对话模型可路由</li>
          <li>缺点：依赖网关服务运行；多一跳本地转发，略有延迟</li>
        </ul>
      </li>
      <li>
        own-login（适用工具）：由 CLI 内部登录驱动
        <ul>
          <li>优点：无需配置 API Key，登录态即用</li>
          <li>缺点：仅部分工具支持，需在 CLI 内完成登录</li>
        </ul>
      </li>
    </ol>
  </ProviderPopover>
);

/** 编码 CLI 内容面板组件 */
export function CodeCliContentPanel({
  selectedCliTool,
  activeMeta,
  versionStatus,
  versionCard,
  installingTools,
  upgradingTools,
  installError,
  providerState,
  supportedProviders,
  providerConfigs,
  currentProviderId,
  currentProviderModelName,
  resolveProviderMeta,
  onInstall,
  onUpgrade,
  onRemove,
  onLaunch,
  onStop,
  onConfigure,
  onToggleCurrent,
  onReorder,
  togglingProviderId,
  connectionMismatch,
  claudeLoginStatus,
  onLogin,
  onCustomToolsChanged,
  providerSourceLoading = false,
  providerSourceError = null,
  onRetryProviderSource,
}: CodeCliContentPanelProps) {
  // info 供应商搜索关键字
  const [providerSearch, setProviderSearch] = useState('');
  // info 安装错误详情对话框可见
  const [showInstallError, setShowInstallError] = useState(false);
  // info 下载源设置对话框可见
  const [showInstallSettings, setShowInstallSettings] = useState(false);

  // info 切换工具时清空搜索与错误弹窗状态
  useEffect(() => {
    setProviderSearch('');
    setShowInstallError(false);
  }, [selectedCliTool]);

  // info 供应商数据源重试（空实现兜底，避免按钮无响应）
  const handleRetryProviderSource = useCallback(() => {
    onRetryProviderSource?.();
  }, [onRetryProviderSource]);

  return (
    <PanelWrapper>
      <Inner>
        {/* info 下载源设置入口（全局影响所有 CLI 安装下载，独立于当前选中工具） */}
        <InstallSettingsBar>
          <InstallSettingsText>
            <InstallSettingsTitle>下载源设置</InstallSettingsTitle>
            <InstallSettingsDesc>配置国内镜像与签名校验，加速或绕开受限网络下的 CLI 安装下载</InstallSettingsDesc>
          </InstallSettingsText>
          <Button
            size="small"
            icon={<SettingOutlined />}
            onClick={() => setShowInstallSettings(true)}
          >
            设置
          </Button>
        </InstallSettingsBar>

        {/* info 下载源设置对话框 */}
        <InstallSettingsDialog
          open={showInstallSettings}
          onClose={() => setShowInstallSettings(false)}
        />

        {versionCard.visible && (
          // info 版本状态卡
          <VersionStatusCard
            toolId={selectedCliTool}
            toolName={activeMeta.label}
            status={versionStatus}
            onInstall={onInstall}
            onUpgrade={onUpgrade}
            onRemove={onRemove}
            onLaunch={onLaunch}
            onStop={onStop}
            isInstalling={installingTools.has(selectedCliTool)}
            isUpgrading={upgradingTools.has(selectedCliTool)}
            canLaunch={versionCard.canLaunch}
            launching={versionCard.launching}
            running={versionCard.running}
            stopping={versionCard.stopping}
            launchDisabledHint={
              versionCard.visible && !versionCard.canLaunch
                ? `请先在下方为「${activeMeta.label}」配置模型供应商，再启动`
                : undefined
            }
            installError={installError}
            onShowError={() => setShowInstallError(true)}
            gatewayMode={versionCard.gatewayMode}
            gatewayRunning={versionCard.gatewayRunning}
            gatewayBusy={versionCard.gatewayBusy}
            onOpenDashboard={versionCard.onOpenDashboard}
            onOpenWebUi={versionCard.onOpenWebUi}
          />
        )}

        {/* info 安装/卸载失败完整错误详情对话框 */}
        <BinaryInstallErrorDialog
          error={
            showInstallError && installError
              ? { name: activeMeta.label, message: installError, action: 'install' }
              : null
          }
          onOpenChange={(open) => !open && setShowInstallError(false)}
        />

        {connectionMismatch && (
          // info 连接对账不一致警示条（磁盘配置与面板所选不一致时展示）
          <ConnectionAlert
            type="warning"
            showIcon
            message="磁盘配置与面板所选连接不一致"
            description={`磁盘当前模型：${connectionMismatch.onDiskModel ?? '（无）'}，面板所选：${connectionMismatch.currentModel}。建议在下方重新保存配置以同步。`}
          />
        )}

        {providerState.providerless || versionCard.gatewayMode ? (
          // info provider-less / OpenClaw 工具提示（CLI 内登录或独立 gateway 管理）
          <ProviderlessHint>
            {versionCard.gatewayMode
              ? 'OpenClaw 网关由独立服务管理，无需在此选择模型供应商。'
              : '该工具由 CLI 内登录驱动，无需在此选择模型供应商。'}
          </ProviderlessHint>
        ) : (
          <ProviderSection>
            <SectionHeader>
              <SectionTitleWrap>
                <SectionTitle>模型供应商</SectionTitle>
                {/* info 模型供应商 / 本地 API 网关功能提示（hover 触发） */}
                <Popover content={PROVIDER_INTRO_CONTENT} title="模型供应商说明" trigger="hover">
                  <ProviderHintIcon>
                    <QuestionCircleOutlined />
                  </ProviderHintIcon>
                </Popover>
              </SectionTitleWrap>
              {supportedProviders.length > 0 && (
                // info 供应商搜索框
                <SearchInput
                  size="small"
                  allowClear
                  prefix={<SearchOutlined />}
                  placeholder="搜索供应商"
                  value={providerSearch}
                  onChange={(event) => setProviderSearch(event.target.value)}
                />
              )}
            </SectionHeader>
            {/* info 供应商数据源加载/错误提示（重试防重由按钮 loading 保证） */}
            <ProviderSourceNotice
              loading={providerSourceLoading}
              error={providerSourceError}
              onRetry={handleRetryProviderSource}
            />
            <ConfigList
              providers={supportedProviders}
              providerConfigs={providerConfigs}
              currentProviderId={currentProviderId}
              currentProviderModelName={currentProviderModelName}
              resolveMeta={resolveProviderMeta}
              onConfigure={onConfigure}
              onToggleCurrent={onToggleCurrent}
              onReorder={onReorder}
              searchTerm={providerSearch}
              togglingProviderId={togglingProviderId}
              toolName={activeMeta.label}
              claudeLoginStatus={claudeLoginStatus}
              onLogin={onLogin}
              // info 无匹配供应商时展示该工具所需的协议说明
              emptyHint={CLI_TOOL_PROTOCOL_REQUIREMENT[selectedCliTool]}
            />
            {/* info 添加供应商入口（供应商管理位于 OpenClaw 应用内，以提示引导） */}
            <AddProviderButton
              size="small"
              icon={<PlusOutlined />}
              onClick={() =>
                message.info('请在 OpenClaw 应用的供应商设置中添加供应商，添加后此处会自动出现')
              }
            >
              添加供应商
            </AddProviderButton>
          </ProviderSection>
        )}

        {/* info 自定义工具管理区（全局：添加/编辑/删除自定义工具，独立于当前选中工具） */}
        <CustomToolManager onCustomToolsChanged={onCustomToolsChanged} />
      </Inner>
    </PanelWrapper>
  );
}
