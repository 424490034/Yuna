// info 编码 CLI 面板展开体组件（版本状态卡 + 连接对账警示条 + 供应商配置区 + 弹窗簇）
// info 差异：下载源条与 CustomToolManager 全局块移至设置页全局区（Task 11 接线）
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Popover } from 'antd';
import { PlusOutlined, QuestionCircleOutlined, SearchOutlined } from '@ant-design/icons';
import { useI18n } from '../../../i18n';
import type { ToolViewModel } from '../../../hooks/codeCli/panel/toolViewModel.types';
import {
  useCodeCliAcpAdapterInstall,
  useCodeCliAcpAdapterStatus,
  type AcpAdapterState,
} from '../../../apis/codeCliAcp';
import { CLI_TOOL_PROTOCOL_REQUIREMENT } from './cliTools';
import { CodeCliPanelDialogs } from './CodeCliPanelDialogs';
import { ConfigList } from './ConfigList';
import { VersionStatusCard } from './VersionStatusCard';
import { CodeCliAcpSwitch } from './CodeCliAcpSwitch';
import { useAntdStatic } from './useAntdStatic';
import { getYunaRootPopupContainer } from '../../../utils/yunaPopupContainer';
import { CODE_CLI_TOOL_PRESET_MAP, isAcpFirstBatchCli } from '../../../../../../../../../shared/data/presets/codeCliTools';

import {
  AddProviderButton,
  ConnectionAlert,
  Inner,
  PanelWrapper,
  ProviderHintIcon,
  ProviderlessHint,
  ProviderPopover,
  ProviderSection,
  SearchInput,
  SectionHeader,
  SectionTitle,
  SectionTitleWrap,
} from './codeCliToolPanelBody.styles';

// info 面板展开体组件 Props
export interface CodeCliToolPanelBodyProps {
  // info 当前工具视图模型
  vm: ToolViewModel;
  // info 弹窗挂载容器（Task 9/10 弹窗与浮层挂载窗口容器内预留）
  containerEl: HTMLElement | null;
}

/** 编码 CLI 面板展开体组件 */
export function CodeCliToolPanelBody({ vm, containerEl }: CodeCliToolPanelBodyProps) {
  // info i18n 翻译函数
  const { t } = useI18n();
  // info 上下文化 message 句柄（添加供应商引导提示）
  const { message } = useAntdStatic();
  // info 供应商搜索关键字
  const [providerSearch, setProviderSearch] = useState('');
  // info 安装/升级错误详情弹窗可见（版本卡错误行触发）
  const [showInstallError, setShowInstallError] = useState(false);
  // info 打开错误详情弹窗
  const handleShowError = useCallback(() => setShowInstallError(true), []);
  // info 关闭错误详情弹窗
  const handleCloseError = useCallback(() => setShowInstallError(false), []);
  // info 浮层挂载容器获取函数（优先挂面板容器，缺省回退窗口根，避免被设置浮层遮挡）
  const getPopupContainer = useMemo(
    () => () => containerEl ?? getYunaRootPopupContainer(),
    [containerEl],
  );
  // info 当前工具是否安装中
  const isInstalling = vm.isInstalling;
  // info 当前工具是否升级中
  const isUpgrading = vm.isUpgrading;
  // info 启动禁用提示（未选供应商时引导配置）
  const launchDisabledHint = !vm.versionCard.canLaunch
    ? t('settings.codeCli.panel.launchDisabledHint', { tool: vm.activeMeta.label })
    : undefined;
  // info 判断工具是否接入 ACP（preset 含 acp 字段；非法 id 一律 false）
  const isAcpCapableTool = useCallback((toolId: string): boolean => {
    if (!Object.prototype.hasOwnProperty.call(CODE_CLI_TOOL_PRESET_MAP, toolId)) {
      return false;
    }
    const preset = CODE_CLI_TOOL_PRESET_MAP[toolId as keyof typeof CODE_CLI_TOOL_PRESET_MAP];
    return Boolean(preset?.acp) && isAcpFirstBatchCli(toolId);
  }, []);
  // info 是否 adapter 型且属于首批开放范围
  const hasAcpAdapter = useMemo(() => {
    const preset = CODE_CLI_TOOL_PRESET_MAP[vm.activeMeta.id as keyof typeof CODE_CLI_TOOL_PRESET_MAP];
    return Boolean(
      preset?.acp?.kind === 'adapter' && isAcpFirstBatchCli(vm.activeMeta.id),
    );
  }, [vm.activeMeta.id]);
  // info adapter 状态（设置卡展示/重试）
  const [adapterState, setAdapterState] = useState<AcpAdapterState | undefined>(undefined);
  const [, fetchAdapterStatus] = useCodeCliAcpAdapterStatus();
  const [, fetchAdapterInstall] = useCodeCliAcpAdapterInstall();
  // info 面板打开时拉取 adapter 实际安装状态
  useEffect(() => {
    if (!hasAcpAdapter) {
      setAdapterState(undefined);
      return;
    }
    let cancelled = false;
    void fetchAdapterStatus({ data: { cliId: vm.activeMeta.id } })
      .then((res) => {
        if (!cancelled) {
          setAdapterState(res.data?.state);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setAdapterState({ status: 'not-installed' });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [fetchAdapterStatus, hasAcpAdapter, vm.activeMeta.id]);
  // info 手动安装/修复 adapter
  const handleInstallAdapter = useCallback(async () => {
    const res = await fetchAdapterInstall({ data: { cliId: vm.activeMeta.id } });
    const payload = res.data;
    if (payload?.state) {
      setAdapterState(payload.state);
    }
    if (payload?.error) {
      message.error(payload.error.message);
    }
  }, [fetchAdapterInstall, message, vm.activeMeta.id]);
  // info 模型供应商功能说明内容（hover 展示，数字排列功能点与优缺点）
  const providerIntroContent = (
    <ProviderPopover>
      <p>{t('settings.codeCli.panel.popoverIntro')}</p>
      <ol>
        <li>
          {t('settings.codeCli.panel.popoverRealTitle')}
          <ul>
            <li>{t('settings.codeCli.panel.popoverRealPro')}</li>
            <li>{t('settings.codeCli.panel.popoverRealCon')}</li>
          </ul>
        </li>
        <li>
          {t('settings.codeCli.panel.popoverGatewayTitle')}
          <ul>
            <li>{t('settings.codeCli.panel.popoverGatewayPro')}</li>
            <li>{t('settings.codeCli.panel.popoverGatewayCon')}</li>
          </ul>
        </li>
        <li>
          {t('settings.codeCli.panel.popoverOwnLoginTitle')}
          <ul>
            <li>{t('settings.codeCli.panel.popoverOwnLoginPro')}</li>
            <li>{t('settings.codeCli.panel.popoverOwnLoginCon')}</li>
          </ul>
        </li>
      </ol>
    </ProviderPopover>
  );

  return (
    <PanelWrapper>
      <Inner>
        {vm.versionCard.visible && (
          // info 版本状态卡（安装/升级/卸载/启动；gateway/DSH/Hermes 分支由版本卡内部处理）
          <VersionStatusCard
            toolId={vm.activeMeta.id}
            toolName={vm.activeMeta.label}
            status={vm.versionStatus}
            onInstall={vm.handlers.install}
            onUpgrade={vm.handlers.upgrade}
            onRemove={vm.handlers.remove}
            onLaunch={vm.handlers.start}
            onStop={vm.handlers.stop}
            isInstalling={isInstalling}
            isUpgrading={isUpgrading}
            canLaunch={vm.versionCard.canLaunch}
            launching={vm.versionCard.launching}
            running={vm.versionCard.running}
            stopping={vm.versionCard.stopping}
            launchDisabledHint={launchDisabledHint}
            installError={vm.currentInstallError}
            onShowError={handleShowError}
            gatewayMode={vm.versionCard.gatewayMode}
            gatewayRunning={vm.versionCard.gatewayRunning}
            gatewayBusy={vm.versionCard.gatewayBusy}
            onOpenDashboard={vm.versionCard.onOpenDashboard}
            onOpenWebUi={vm.versionCard.onOpenWebUi}
          />
        )}

        {/* info 弹窗簇（配置编辑 / 网关配置 / 启动 / 安装错误详情，全部挂载面板容器内） */}
        <CodeCliPanelDialogs
          vm={vm}
          containerEl={containerEl}
          showError={showInstallError}
          onCloseError={handleCloseError}
        />

        {/* info ACP 对话接入开关（preset 有 acp 字段才渲染；写 toolState.acpEnabled 持久化） */}
        <CodeCliAcpSwitch
          enabled={vm.acpEnabled}
          acpAvailable={isAcpCapableTool(vm.activeMeta.id)}
          onToggle={vm.onToggleAcp}
          adapter={hasAcpAdapter ? adapterState : undefined}
          onInstallAdapter={hasAcpAdapter ? handleInstallAdapter : undefined}
        />

        {vm.connectionMismatch && (
          // info 连接对账不一致警示条（磁盘配置与面板所选不一致时展示）
          <ConnectionAlert
            type="warning"
            showIcon
            message={t('settings.codeCli.panel.connectionMismatchTitle')}
            description={t('settings.codeCli.panel.connectionMismatchDesc', {
              onDisk: vm.connectionMismatch.onDiskModel ?? t('settings.codeCli.panel.missingOnDisk'),
              current: vm.connectionMismatch.currentModel,
            })}
          />
        )}

        {vm.isProviderless || vm.versionCard.gatewayMode ? (
          // info provider-less / OpenClaw 工具提示（CLI 内登录或独立 gateway 管理）
          <ProviderlessHint>
            {vm.versionCard.gatewayMode
              ? t('settings.codeCli.panel.gatewayHint')
              : t('settings.codeCli.panel.providerlessHint')}
          </ProviderlessHint>
        ) : (
          <ProviderSection>
            <SectionHeader>
              <SectionTitleWrap>
                <SectionTitle>{t('settings.codeCli.panel.sectionTitle')}</SectionTitle>
                {/* info 模型供应商/本地网关功能提示（hover 触发） */}
                <Popover
                  content={providerIntroContent}
                  title={t('settings.codeCli.panel.popoverTitle')}
                  trigger="hover"
                  getPopupContainer={getPopupContainer}
                >
                  <ProviderHintIcon>
                    <QuestionCircleOutlined />
                  </ProviderHintIcon>
                </Popover>
              </SectionTitleWrap>
              {vm.supportedProviders.length > 0 && (
                // info 供应商搜索框
                <SearchInput
                  size="small"
                  allowClear
                  prefix={<SearchOutlined />}
                  placeholder={t('settings.codeCli.panel.searchPlaceholder')}
                  value={providerSearch}
                  onChange={(event) => setProviderSearch(event.target.value)}
                />
              )}
            </SectionHeader>
            <ConfigList
              providers={vm.supportedProviders}
              providerConfigs={vm.providerConfigs}
              currentProviderId={vm.currentProviderId}
              currentProviderModelName={vm.currentProviderModelName}
              resolveMeta={vm.resolveProviderMeta}
              onConfigure={vm.handlers.configure}
              onToggleCurrent={vm.handlers.toggleCurrent}
              onReorder={vm.handlers.reorder}
              searchTerm={providerSearch}
              togglingProviderId={vm.togglingProviderId}
              toolName={vm.activeMeta.label}
              claudeLoginStatus={vm.claudeLoginStatus}
              onLogin={vm.handlers.login}
              // info 无匹配供应商时展示该工具所需的协议说明
              emptyHint={CLI_TOOL_PROTOCOL_REQUIREMENT[vm.activeMeta.id]}
            />
            {/* info 添加供应商入口（供应商管理位于平台供应商设置，以提示引导） */}
            <AddProviderButton
              size="small"
              icon={<PlusOutlined />}
              onClick={() => message.info(t('settings.codeCli.addProviderHint'))}
            >
              {t('settings.codeCli.panel.addProvider')}
            </AddProviderButton>
          </ProviderSection>
        )}
      </Inner>
    </PanelWrapper>
  );
}

