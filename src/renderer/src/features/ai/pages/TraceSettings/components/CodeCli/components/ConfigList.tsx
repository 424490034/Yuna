// info 编码 CLI provider 配置列表组件（antd + styled-components 实现）
// info 支持拖拽排序（@dnd-kit ReorderableList）
import { useMemo } from 'react';
import styled from 'styled-components';
import { ApiOutlined } from '@ant-design/icons';
import { Color } from '../../../../../../../styles/Color';
import { FontSize } from '../../../../../../../styles/FontSize';
import type { CliProviderConfig } from '../../../../../../../../../shared/types/codeCli';
import {
  CLI_OWN_LOGIN_PROVIDER_ID,
  isApiGatewayProviderId,
} from '../../../../../../../../../shared/types/codeCli';
import type { ProviderAccount } from '../../../../../../../features/openclaw/lib/providers';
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
  color: ${Color.TextSecondary};
`;

// info 无匹配供应商空态卡片（与供应商卡片同风格，明确告知缺失协议并引导配置）
const EmptyStateCard = styled.div`
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  padding: 32px 24px;
  border: 1px dashed ${Color.BorderColor};
  border-radius: 12px;
  background: ${Color.WhiteBg};
  text-align: center;
`;

// info 空态图标（协议缺失提示）
const EmptyStateIcon = styled(ApiOutlined)`
  font-size: 28px;
  color: ${Color.BorderColor};
  margin-bottom: 4px;
`;

// info 空态主标题
const EmptyStateTitle = styled.div`
  font-size: ${FontSize.Medium};
  font-weight: 600;
  color: ${Color.TextPrimary};
`;

// info 空态说明文字
const EmptyStateDesc = styled.div`
  font-size: ${FontSize.XSmall};
  color: ${Color.TextSecondary};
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
  // info 归一化搜索关键字（转小写去空白）
  const normalizedSearch = searchTerm?.trim().toLowerCase() ?? '';

  // info 按搜索关键字过滤供应商列表（own-login 按自身标题匹配）
  const displayedProviders = useMemo(() => {
    if (!normalizedSearch) return providers;
    return providers.filter((provider) => {
      const name =
        provider.id === CLI_OWN_LOGIN_PROVIDER_ID
          ? `使用 ${toolName} 自身登录`
          : resolveMeta(provider, providerConfigs[provider.id]).providerName;
      return name.toLowerCase().includes(normalizedSearch);
    });
  }, [providers, normalizedSearch, resolveMeta, providerConfigs, toolName]);

  // info 无可用供应商空态卡片（按工具展示缺失协议的引导说明）
  if (providers.length === 0) {
    return (
      <EmptyStateCard>
        <EmptyStateIcon />
        <EmptyStateTitle>缺少匹配的模型供应商</EmptyStateTitle>
        <EmptyStateDesc>
          {emptyHint
            ? `${emptyHint}。请在下方点击「添加供应商」，配置对应协议的模型，添加后此处会自动出现。`
            : '暂无可用供应商，请先在「模型」页面配置'}
        </EmptyStateDesc>
      </EmptyStateCard>
    );
  }

  // info 搜索无匹配提示
  if (displayedProviders.length === 0) {
    return <NoMatch>未找到匹配的供应商</NoMatch>;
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
              providerName={`使用 ${toolName} 自身登录`}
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
                ? '通过本地 API 网关转发请求，真实 Key 不落盘'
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
