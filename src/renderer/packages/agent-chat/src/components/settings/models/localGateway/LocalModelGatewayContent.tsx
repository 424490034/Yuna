// info 本地模型网关面板内容：网关列表、创建入口、编辑抽屉与只读条目

import { useCallback, useMemo, useState } from 'react';
import { Alert, Button, Empty, Spin } from 'antd';
import { PlusOutlined, ReloadOutlined } from '@ant-design/icons';

import type { LocalModelGatewayView } from '../../../../vendor/shared/ide/localModelGateway';
import type { ProviderAccount } from '../../../../types/codeCli';
import { useOpenClawProviderAccounts } from '../../../../hooks/codeCli/useOpenClawProviderAccounts';
import { useI18n } from '../../../../i18n';
import { LocalLlmEntryCard } from '../../../../../../ide/src/features/localLlm/components/LocalLlmEntryCard';
import { LocalModelGatewayCard } from './LocalModelGatewayCard';
import { LocalModelGatewayReadonlyCard } from './LocalModelGatewayReadonlyCard';
import {
  LocalModelGatewayEditDrawer,
  type LocalModelGatewaySubmitValues,
} from './LocalModelGatewayEditDrawer';
import { useLocalModelGateways } from './useLocalModelGateways';

// info 本地模型网关面板内容
export function LocalModelGatewayContent() {
  const { t } = useI18n();
  // info 网关列表与操作
  const gateways = useLocalModelGateways();
  // info 底层供应商账户（OpenClaw 平台账户）
  const providerAccounts = useOpenClawProviderAccounts();
  // info 抽屉开关
  const [drawerOpen, setDrawerOpen] = useState(false);
  // info 编辑目标（null 表示新增）
  const [editing, setEditing] = useState<LocalModelGatewayView | null>(null);

  // info 可用底层供应商（仅启用账户）
  const enabledAccounts: ProviderAccount[] = useMemo(
    () => providerAccounts.accounts.filter((account) => account.enabled),
    [providerAccounts.accounts],
  );

  // info 打开新增抽屉
  const openCreate = useCallback(() => {
    setEditing(null);
    setDrawerOpen(true);
  }, []);

  // info 打开编辑抽屉
  const openEdit = useCallback((gateway: LocalModelGatewayView) => {
    setEditing(gateway);
    setDrawerOpen(true);
  }, []);

  // info 关闭抽屉
  const closeDrawer = useCallback(() => {
    setDrawerOpen(false);
    setEditing(null);
  }, []);

  // info 切换启停
  const handleToggle = useCallback(
    (id: string, enabled: boolean) => {
      if (enabled) void gateways.startGateway(id);
      else void gateways.stopGateway(id);
    },
    [gateways],
  );

  // info 更新展示地址选择
  const handleChangeVisibleHosts = useCallback(
    (id: string, hosts: string[]) => {
      void gateways.updateGateway({ id, visibleHosts: hosts });
    },
    [gateways],
  );

  // info 手动恢复供应商
  const handleResetProvider = useCallback(
    (id: string, providerId: string) => {
      void gateways.resetProvider(id, providerId);
    },
    [gateways],
  );

  // info 提交抽屉表单
  const handleSubmit = useCallback(
    async (values: LocalModelGatewaySubmitValues, id?: string): Promise<boolean> => {
      if (id) {
        // info 取列表最新快照，避免抽屉打开期间卡片改动被旧值覆盖
        const latest = gateways.gateways.find((item) => item.id === id);
        return gateways.updateGateway({
          id,
          name: values.name,
          mode: values.mode,
          providers: values.providers,
          failover: values.failover,
          protocol: values.protocol,
          lanEnabled: values.lanEnabled,
          visibleHosts: latest?.visibleHosts ?? editing?.visibleHosts ?? [],
        });
      }
      return gateways.createGateway({
        name: values.name,
        mode: values.mode,
        providers: values.providers,
        failover: values.failover,
        protocol: values.protocol,
        lanEnabled: values.lanEnabled,
        visibleHosts: [],
      });
    },
    [editing, gateways],
  );

  return (
    <div className="ref-settings-panel ref-settings-panel--local-gateway">
      <LocalLlmEntryCard />
      <p className="ref-settings-models-hint">{t('settings.localModelGateway.hint')}</p>

      <div className="ref-local-gateway-toolbar">
        <span className="ref-local-gateway-count">
          {t('settings.localModelGateway.count', { count: gateways.gateways.length })}
        </span>
        {/* info 操作区统一靠右：刷新 + 新增 */}
        <div className="ref-local-gateway-actions">
          <Button
            type="text"
            icon={<ReloadOutlined />}
            title={t('common.refresh')}
            aria-label={t('common.refresh')}
            loading={gateways.refreshing}
            onClick={() => void gateways.manualRefresh()}
          />
          <Button
            type="primary"
            shape="circle"
            icon={<PlusOutlined />}
            title={t('settings.localModelGateway.addBtn')}
            aria-label={t('settings.localModelGateway.addBtn')}
            onClick={openCreate}
          />
        </div>
      </div>

      {gateways.error ? (
        <Alert type="error" showIcon closable message={gateways.error} />
      ) : null}

      {gateways.loading ? (
        <div className="ref-local-gateway-loading">
          <Spin />
        </div>
      ) : gateways.gateways.length === 0 ? (
        <Empty
          description={t('settings.localModelGateway.empty')}
          image={Empty.PRESENTED_IMAGE_SIMPLE}
        />
      ) : (
        <div className="ref-local-gateway-list">
          {gateways.gateways.map((gateway) => (
            <LocalModelGatewayCard
              key={gateway.id}
              gateway={gateway}
              busy={gateways.pendingIds.has(gateway.id)}
              onToggle={handleToggle}
              onEdit={openEdit}
              onRemove={(id) => gateways.removeGateway(id)}
              onChangeVisibleHosts={handleChangeVisibleHosts}
              onResetProvider={handleResetProvider}
            />
          ))}
        </div>
      )}

      {gateways.readonlyGateways.length > 0 ? (
        <div className="ref-local-gateway-readonly">
          <div className="ref-local-gateway-section-title">
            {t('settings.localModelGateway.readonlyTitle')}
          </div>
          <div className="ref-local-gateway-list">
            {gateways.readonlyGateways.map((entry) => (
              <LocalModelGatewayReadonlyCard key={entry.id} entry={entry} />
            ))}
          </div>
        </div>
      ) : null}

      <LocalModelGatewayEditDrawer
        open={drawerOpen}
        gateway={editing}
        accounts={enabledAccounts}
        submitting={gateways.saving}
        onClose={closeDrawer}
        onSubmit={handleSubmit}
      />
    </div>
  );
}
