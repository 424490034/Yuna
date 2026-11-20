import { t } from '../../../i18n';
import React from 'react';
import type { DownloadPluginDescriptor } from '../../../../../../../main/utils/downloadPlugins/types';
import type { DownloadPluginMarketplaceItem } from '../../../../../../../main/utils/downloadPlugins/marketplaceTypes';
import { DownloaderButton } from '../../../components/ui/Button';
import { DownloaderSwitch } from '../../../components/ui/Form';
import type { PluginMoveDirection } from '../hooks/usePluginOrder';
import { EmptyText } from '../sectionStyles';
import {
  ListHeader,
  ListHeaderActions,
  ListPanel,
  ListRow,
  ListScroll,
  OrderControls,
  OrderStatus,
  RowActions,
  RowMeta,
  RowTitle,
  SelectArea,
} from '../styles';

/** 插件列表属性 */
export interface PluginListProps {
  /** 插件列表 */
  plugins: DownloadPluginDescriptor[];
  /** 当前选中插件 */
  activeId?: string;
  /** 正在操作的插件 */
  busyId: string | null;
  /** 选择插件 */
  onSelect: (pluginId: string) => void;
  /** 启用或停用插件 */
  onToggle: (plugin: DownloadPluginDescriptor, enabled: boolean) => void;
  /** 空态文本 */
  emptyText?: string;
  /** 可更新的市场条目 */
  updates?: Map<string, DownloadPluginMarketplaceItem>;
  /** 正在更新的插件标识 */
  updateBusyId?: string | null;
  /** 更新插件 */
  onUpdate?: (item: DownloadPluginMarketplaceItem) => void;
  /** 移动插件顺序 */
  onMove?: (pluginId: string, direction: PluginMoveDirection) => void;
  /** 判断能否移动 */
  canMove?: (pluginId: string, direction: PluginMoveDirection) => boolean;
  /** 重置插件顺序 */
  onResetOrder?: () => void;
  /** 是否正在保存排序 */
  orderBusy?: boolean;
  /** 排序保存错误 */
  orderError?: string | null;
  /** 排序是否已保存 */
  orderSaved?: boolean;
  /** 是否禁用排序调整 */
  reorderDisabled?: boolean;
}

/**
 * 插件列表
 * @param props 列表属性
 * @returns 插件列表元素
 */
export const PluginList: React.FC<PluginListProps> = ({
  plugins,
  activeId,
  busyId,
  onSelect,
  onToggle,
  emptyText,
  updates,
  updateBusyId = null,
  onUpdate,
  onMove,
  canMove,
  onResetOrder,
  orderBusy = false,
  orderError = null,
  orderSaved = false,
  reorderDisabled = false,
}: PluginListProps) => {
  /** 判断是否允许移动 */
  const isMoveEnabled = (pluginId: string, direction: PluginMoveDirection) =>
    !orderBusy && !reorderDisabled && (canMove?.(pluginId, direction) ?? true);

  return (
    <ListPanel>
      <ListHeader>
        <span>{t('Installed plugins')}</span>
        <ListHeaderActions>
          <span>
            {plugins.length} {t('items')}
          </span>
          {onResetOrder ? (
            <DownloaderButton
              variant="ghost"
              size="xs"
              title={t('Reset plugin order')}
              disabled={orderBusy}
              onClick={onResetOrder}
            >
              {t('Reset')}
            </DownloaderButton>
          ) : null}
        </ListHeaderActions>
      </ListHeader>
      {orderError ? <OrderStatus $error>{orderError}</OrderStatus> : null}
      {!orderError && orderBusy ? (
        <OrderStatus>{t('Saving plugin order...')}</OrderStatus>
      ) : null}
      {!orderError && !orderBusy && reorderDisabled ? (
        <OrderStatus>{t('Clear search to reorder plugins')}</OrderStatus>
      ) : null}
      {!orderError && !orderBusy && !reorderDisabled && orderSaved ? (
        <OrderStatus>{t('Plugin order saved')}</OrderStatus>
      ) : null}
      <ListScroll>
        {plugins.length === 0 ? (
          <EmptyText>{emptyText ?? t('No plugins')}</EmptyText>
        ) : null}
        {plugins.map((plugin) => {
          const updateItem = updates?.get(plugin.manifest.id);
          return (
            <ListRow
              key={plugin.manifest.id}
              $active={plugin.manifest.id === activeId}
            >
              <SelectArea
                type="button"
                onClick={() => onSelect(plugin.manifest.id)}
              >
                <RowTitle>{plugin.manifest.name}</RowTitle>
                <RowMeta>
                  {t('{0} · v{1} · {2} hooks', {
                    '0': plugin.manifest.builtin
                      ? t('Built-in')
                      : t('External'),
                    '1': plugin.manifest.version,
                    '2': plugin.manifest.hooks.length,
                  })}
                </RowMeta>
              </SelectArea>
              <RowActions>
                {onMove ? (
                  <OrderControls>
                    <DownloaderButton
                      variant="ghost"
                      size="icon-sm"
                      aria-label={`${t('Move up one')}: ${plugin.manifest.name}`}
                      title={t('Move up one')}
                      disabled={!isMoveEnabled(plugin.manifest.id, -1)}
                      onClick={() => onMove(plugin.manifest.id, -1)}
                    >
                      ↑
                    </DownloaderButton>
                    <DownloaderButton
                      variant="ghost"
                      size="icon-sm"
                      aria-label={`${t('Move down one')}: ${plugin.manifest.name}`}
                      title={t('Move down one')}
                      disabled={!isMoveEnabled(plugin.manifest.id, 1)}
                      onClick={() => onMove(plugin.manifest.id, 1)}
                    >
                      ↓
                    </DownloaderButton>
                  </OrderControls>
                ) : null}
                {updateItem && onUpdate ? (
                  <DownloaderButton
                    variant="primary"
                    size="xs"
                    loading={updateBusyId === plugin.manifest.id}
                    disabled={
                      updateBusyId !== null &&
                      updateBusyId !== plugin.manifest.id
                    }
                    onClick={() => onUpdate(updateItem)}
                  >
                    {t('Update')}
                  </DownloaderButton>
                ) : null}
                <DownloaderSwitch
                  checked={plugin.enabled}
                  disabled={busyId === plugin.manifest.id}
                  ariaLabel={t('Enable {0}', { '0': plugin.manifest.name })}
                  onChange={(checked) => onToggle(plugin, checked)}
                />
              </RowActions>
            </ListRow>
          );
        })}
      </ListScroll>
    </ListPanel>
  );
};
