// info 本地模型网关面板内容：网关列表、创建入口与编辑抽屉

import { useCallback, useMemo, useState } from 'react';
import { Alert, Button, Empty, Spin } from 'antd';

import type { LocalModelGatewayView } from '../../../../../../../../../../shared/ide/localModelGateway';
import type { ProviderAccount } from '../../../../types/codeCli';
import { useOpenClawProviderAccounts } from '../../../../hooks/codeCli/useOpenClawProviderAccounts';
import { useI18n } from '../../../../i18n';
import { LocalModelGatewayCard } from './LocalModelGatewayCard';
import {
  LocalModelGatewayEditDrawer,
  type LocalModelGatewayFormValues,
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

  // info 提交抽屉表单
  const handleSubmit = useCallback(
    async (values: LocalModelGatewayFormValues, id?: string): Promise<boolean> => {
      if (id) {
        // info 取列表最新快照，避免抽屉打开期间卡片改动被旧值覆盖
        const latest = gateways.gateways.find((item) => item.id === id);
        return gateways.updateGateway({
          id,
          name: values.name,
          providerId: values.providerId,
          providerLabel:
            enabledAccounts.find((account) => account.id === values.providerId)?.label ??
            values.providerId,
          modelId: values.modelId,
          modelLabel: values.modelId,
          protocol: values.protocol,
          lanEnabled: values.lanEnabled,
          visibleHosts: latest?.visibleHosts ?? editing?.visibleHosts ?? [],
        });
      }
      return gateways.createGateway({
        name: values.name?.trim() ?? '',
        providerId: values.providerId,
        providerLabel:
          enabledAccounts.find((account) => account.id === values.providerId)?.label ??
          values.providerId,
        modelId: values.modelId,
        modelLabel: values.modelId,
        protocol: values.protocol,
        lanEnabled: values.lanEnabled,
        visibleHosts: [],
      });
    },
    [enabledAccounts, editing, gateways],
  );

  return (
    <div className="ref-settings-panel ref-settings-panel--local-gateway">
      <p className="ref-settings-models-hint">{t('settings.localModelGateway.hint')}</p>

      <div className="ref-local-gateway-toolbar">
        <span className="ref-local-gateway-count">
          {t('settings.localModelGateway.count', { count: gateways.gateways.length })}
        </span>
        <Button type="primary" onClick={openCreate}>
          {t('settings.localModelGateway.addBtn')}
        </Button>
      </div>

      {gateways.error ? (
        <Alert
          type="error"
          showIcon
          closable
          message={gateways.error}
          action={
            <Button
              size="small"
              loading={gateways.refreshing}
              onClick={() => void gateways.manualRefresh()}
            >
              {t('common.refresh')}
            </Button>
          }
        />
      ) : null}

      {gateways.loading ? (
        <div className="ref-local-gateway-loading">
          <Spin />
        </div>
      ) : gateways.gateways.length === 0 ? (
        <Empty
          description={t('settings.localModelGateway.empty')}
          image={Empty.PRESENTED_IMAGE_SIMPLE}
        >
          <Button type="primary" onClick={openCreate}>
            {t('settings.localModelGateway.addBtn')}
          </Button>
        </Empty>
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
            />
          ))}
        </div>
      )}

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
