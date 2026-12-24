// info 编码 CLI provider 配置列表组件（antd + styled-components 实现）
// info 支持拖拽排序（@dnd-kit ReorderableList）
import { useMemo } from 'react';
import styled from 'styled-components';
import { ApiOutlined } from '@ant-design/icons';
import { FontSize } from '../../../vendor/renderer/packages/ide/src/styles/FontSize';
import { FontWeight } from '../../../vendor/renderer/packages/ide/src/styles/FontWeight';
import {
  CLI_OWN_LOGIN_PROVIDER_ID,
  isApiGatewayProviderId,
} from '../../../vendor/shared/types/codeCli';
import type { CliProviderConfig } from '../../../vendor/shared/types/codeCli';
import type { ProviderAccount } from '../../../types/codeCli';
import { useI18n } from '../../../i18n';
import { codeCliTheme } from './codeCliTheme';
import { ProviderCard } from './ProviderCard';
import { ReorderableList } from './ReorderableList';

// info 配置列表接口
export interface ConfigListProps {
  // info 工具名称（own-login 标题文案使用）
  toolName: string;
  // info 供应商列表（已过滤 + 排序，含虚拟条目）
  providers: ProviderAccount[];
  // info provider 配置表
  providerConfigs: Record<string, CliProviderConfig>;
  // info 当前启用的 provider id
  currentProviderId: string | null;
  // info 当前启用的模型名
  currentProviderModelName?: string;
  // info 解析供应商/模型展示名称
  resolveMeta: (provider: ProviderAccount, cfg?: CliProviderConfig) => {
    providerName: string;
    modelName?: string;
  };
  // info 配置回调
  onConfigure: (provider: ProviderAccount) => void;
  // info 启用/停用回调
  onToggleCurrent: (provider: ProviderAccount) => void;
  // info 排序回调
  onReorder: (nextProviders: ProviderAccount[]) => void | Promise<void>;
  // info 搜索关键字（按供应商展示名过滤）
  searchTerm?: string;
  // info 正在启用/停用的 provider id（对应行按钮展示 loading）
  togglingProviderId?: string | null;
  // info Claude own-login 登录状态（null 未探测/不适用，行内 Tag 展示）
  claudeLoginStatus?: boolean | null;
  // info own-login 去登录回调（拉起终端执行 CLI 登录流）
  onLogin?: () => void;
  // info 无匹配供应商时的协议缺失提示（按工具展示所需协议说明）
  emptyHint?: string;
}

// info 无匹配结果提示
const NoMatch = styled.div`
  padding: 24px 0;
  text-align: center;
  font-size: ${FontSize.Small};
  color: ${codeCliTheme.textSecondary};
`;

// info 无匹配供应商空态卡片（与供应商卡片同风格，明确告知缺失协议并引导配置）
const EmptyStateCard = styled.div`
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  padding: 32px 24px;
  border: 1px dashed ${codeCliTheme.borderDefault};
  border-radius: ${codeCliTheme.radiusCard};
  background: ${codeCliTheme.bgSurface};
  text-align: center;
`;

// info 空态图标（协议缺失提示）
const EmptyStateIcon = styled(ApiOutlined)`
  font-size: ${FontSize.XXXXLarge};
  color: ${codeCliTheme.borderDefault};
  margin-bottom: 4px;
`;

// info 空态主标题
const EmptyStateTitle = styled.div`
  font-size: ${FontSize.Medium};
  font-weight: ${FontWeight.SemiBold};
  color: ${codeCliTheme.textPrimary};
`;

// info 空态说明文字
const EmptyStateDesc = styled.div`
  font-size: ${FontSize.XSmall};
  color: ${codeCliTheme.textSecondary};
  line-height: 1.6;
`;

/** 编码 CLI provider 配置列表组件 */
export function ConfigList({
  toolName,
  providers,
  providerConfigs,
  currentProviderId,
  currentProviderModelName,
  resolveMeta,
  onConfigure,
  onToggleCurrent,
  onReorder,
  searchTerm,
  togglingProviderId,
  claudeLoginStatus,
  onLogin,
  emptyHint,
}: ConfigListProps) {
  // info 组件可见文案
  const { t } = useI18n();

  // info own-login 条目展示标题（按工具名生成，搜索匹配与卡片标题共用）
  const ownLoginTitle = t('settings.codeCli.list.ownLoginTitle', { tool: toolName });

  // info 归一化搜索关键字（转小写去空白）
  const normalizedSearch = searchTerm?.trim().toLowerCase() ?? '';

  // info 按搜索关键字过滤供应商列表（own-login 按自身标题匹配）
  const displayedProviders = useMemo(() => {
    if (!normalizedSearch) return providers;
    return providers.filter((provider) => {
      const name =
        provider.id === CLI_OWN_LOGIN_PROVIDER_ID
          ? ownLoginTitle
          : resolveMeta(provider, providerConfigs[provider.id]).providerName;
      return name.toLowerCase().includes(normalizedSearch);
    });
  }, [providers, normalizedSearch, resolveMeta, providerConfigs, ownLoginTitle]);

  // info 无可用供应商空态卡片（按工具展示缺失协议的引导说明）
  if (providers.length === 0) {
    return (
      <EmptyStateCard>
        <EmptyStateIcon />
        <EmptyStateTitle>{t('settings.codeCli.list.emptyTitle')}</EmptyStateTitle>
        <EmptyStateDesc>
          {emptyHint
            ? t('settings.codeCli.list.emptyDescWithHint', { hint: emptyHint })
            : t('settings.codeCli.list.emptyDescFallback')}
        </EmptyStateDesc>
      </EmptyStateCard>
    );
  }

  // info 搜索无匹配提示
  if (displayedProviders.length === 0) {
    return <NoMatch>{t('settings.codeCli.list.noMatch')}</NoMatch>;
  }

  // info 将指定供应商移到顶部（保持其余顺序）
  const moveToTop = (provider: ProviderAccount) => {
    if (providers[0]?.id === provider.id) return;
    const nextProviders = [
      provider,
      ...providers.filter((candidate) => candidate.id !== provider.id),
    ];
    void Promise.resolve(onReorder(nextProviders)).catch(() => undefined);
  };

  return (
    <ReorderableList
      items={providers}
      visibleItems={displayedProviders}
      getId={(provider) => provider.id}
      onReorder={onReorder}
      gap="14px"
      renderItem={(provider, _index, { dragging, dragHandleProps }) => {
        // info 已在顶部的供应商不展示移到顶部按钮
        const isOnTop = providers[0]?.id === provider.id;
        const moveToTopButton = isOnTop ? undefined : () => moveToTop(provider);
        // info own-login 虚拟条目：无模型/无参数配置，仅启用/停用
        if (provider.id === CLI_OWN_LOGIN_PROVIDER_ID) {
          return (
            <ProviderCard
              key={provider.id}
              provider={provider}
              providerName={ownLoginTitle}
              isCurrent={currentProviderId === provider.id}
              ownLogin
              loginStatus={claudeLoginStatus}
              onLogin={onLogin}
              dragging={dragging}
              dragHandleProps={dragHandleProps}
              onMoveToTop={moveToTopButton}
              onToggleCurrent={() => onToggleCurrent(provider)}
              toggleLoading={togglingProviderId === provider.id}
            />
          );
        }
        // info 普通供应商（含网关虚拟条目）
        const cfg = providerConfigs[provider.id];
        const meta = resolveMeta(provider, cfg);
        // info 当前项优先展示当前模型名
        const modelName =
          currentProviderId === provider.id && currentProviderModelName
            ? currentProviderModelName
            : meta.modelName;
        return (
          <ProviderCard
            key={provider.id}
            provider={provider}
            providerName={meta.providerName}
            modelName={modelName}
            description={
              isApiGatewayProviderId(provider.id)
                ? t('settings.codeCli.list.gatewayDesc')
                : undefined
            }
            isCurrent={currentProviderId === provider.id}
            dragging={dragging}
            dragHandleProps={dragHandleProps}
            onMoveToTop={moveToTopButton}
            onConfigure={() => onConfigure(provider)}
            onToggleCurrent={() => onToggleCurrent(provider)}
            toggleLoading={togglingProviderId === provider.id}
          />
        );
      }}
    />
  );
}
