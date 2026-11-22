import { t } from '../../../i18n';
import React from 'react';
import { Modal } from 'antd';
import { useWindowWrapperConfigContext } from '../../../../../providers/windowWrapperConfig';
import { DownloaderButton } from '../../../components/ui/Button';
import { DownloaderSelect } from '../../../components/ui/Form';
import type { PluginHookRankControls } from '../hooks/usePluginHookRank';
import { Badge, EmptyText } from '../sectionStyles';
import {
  HookRankActions,
  HookRankBadgeSlot,
  HookRankField,
  HookRankHint,
  HookRankIntro,
  HookRankLabel,
  HookRankList,
  HookRankMeta,
  HookRankName,
  HookRankRow,
  HookRankStatus,
  HookRankText,
  HookRankToolbar,
} from '../hookRankStyles';

/** 钩子排序对话框属性 */
export interface PluginHookRankDialogProps {
  /** 排序控制结果 */
  controls: PluginHookRankControls;
  /** 关闭回调 */
  onClose: () => void;
}

/**
 * 按钩子的插件排序对话框
 * @param props 对话框属性
 * @returns 对话框元素
 */
export const PluginHookRankDialog: React.FC<PluginHookRankDialogProps> = ({
  controls,
  onClose,
}: PluginHookRankDialogProps) => {
  const { containerId } = useWindowWrapperConfigContext();
  const { saving, error, saved, dirty } = controls;

  return (
    <Modal
      open
      title={t('Per-hook plugin rank')}
      okText={t('Save')}
      cancelText={t('Close')}
      confirmLoading={saving}
      cancelButtonProps={{ disabled: saving }}
      okButtonProps={{ disabled: saving || controls.plugins.length === 0 }}
      closable={!saving}
      mask={{ closable: !saving }}
      centered
      className="dl-confirm-modal"
      getContainer={() =>
        containerId
          ? (document.getElementById(containerId) as HTMLElement)
          : document.body
      }
      onOk={() => void controls.save()}
      onCancel={onClose}
    >
      <HookRankIntro>
        {t(
          'Set the execution order for plugins that contribute to a hook. Plugins without a hook-specific rank fall back to the global order.',
        )}
      </HookRankIntro>
      <HookRankField>
        <HookRankLabel>{t('Hook')}</HookRankLabel>
        <DownloaderSelect
          value={controls.hook}
          options={controls.hookOptions}
          disabled={saving}
          aria-label={t('Select hook')}
          onChange={(event) => controls.selectHook(event.target.value)}
        />
      </HookRankField>
      {error ? <HookRankStatus $error>{error}</HookRankStatus> : null}
      {!error && saving ? (
        <HookRankStatus>{t('Saving hook rank...')}</HookRankStatus>
      ) : null}
      {!error && !saving && saved ? (
        <HookRankStatus>{t('Hook rank saved')}</HookRankStatus>
      ) : null}
      {!error && !saving && !saved && dirty ? (
        <HookRankStatus>{t('Unsaved hook rank changes')}</HookRankStatus>
      ) : null}
      <HookRankToolbar>
        <HookRankHint>
          {t('Plugins not listed for this hook use the global order.')}
        </HookRankHint>
        <DownloaderButton
          variant="ghost"
          size="xs"
          title={t('Reset hook rank')}
          disabled={saving}
          onClick={() => void controls.reset()}
        >
          {t('Reset')}
        </DownloaderButton>
      </HookRankToolbar>
      <HookRankList>
        {controls.plugins.length === 0 ? (
          <EmptyText>{t('No enabled plugins for this hook')}</EmptyText>
        ) : null}
        {controls.plugins.map((plugin) => {
          const { id, name } = plugin.manifest;
          const ranked = controls.rankedIds.has(id);
          return (
            <HookRankRow key={id}>
              <HookRankText>
                <HookRankName>{name}</HookRankName>
                <HookRankMeta>{id}</HookRankMeta>
              </HookRankText>
              <HookRankBadgeSlot>
                {ranked ? null : (
                  <Badge $tone="muted">{t('Uses global order')}</Badge>
                )}
              </HookRankBadgeSlot>
              <HookRankActions>
                <DownloaderButton
                  variant="ghost"
                  size="icon-sm"
                  aria-label={`${t('Move up one')}: ${name}`}
                  title={t('Move up one')}
                  disabled={!controls.canMove(id, -1)}
                  onClick={() => controls.move(id, -1)}
                >
                  ↑
                </DownloaderButton>
                <DownloaderButton
                  variant="ghost"
                  size="icon-sm"
                  aria-label={`${t('Move down one')}: ${name}`}
                  title={t('Move down one')}
                  disabled={!controls.canMove(id, 1)}
                  onClick={() => controls.move(id, 1)}
                >
                  ↓
                </DownloaderButton>
              </HookRankActions>
            </HookRankRow>
          );
        })}
      </HookRankList>
    </Modal>
  );
};
