import { t } from '../../../i18n';
import React, { useCallback, useMemo, useState } from 'react';
import { Modal } from 'antd';
import type { DownloadPluginDescriptor } from '../../../../../../../main/utils/downloadPlugins/types';
import { useWindowWrapperConfigContext } from '../../../../../providers/windowWrapperConfig';
import { DownloaderButton } from '../../../components/ui/Button';
import { DownloaderInput } from '../../../components/ui/Form';
import {
  openFileDialog,
  openSeleteFile,
} from '../../../../../utils/ipcRenderer';
import { ModalBody, PathRow } from '../packageStyles';
import { ActionRow, Notice } from '../sectionStyles';

/** 操作模式 */
type PackageActionMode = 'install' | 'update' | 'uninstall';

/** 外部插件操作属性 */
export interface PluginPackageActionsProps {
  /** 当前插件 */
  plugin?: DownloadPluginDescriptor;
  /** 是否操作中 */
  busy: boolean;
  /** 安装插件 */
  onInstall: (sourcePath: string) => Promise<void>;
  /** 更新插件 */
  onUpdate: (id: string, sourcePath: string) => Promise<void>;
  /** 卸载插件 */
  onUninstall: (id: string) => Promise<void>;
}

/**
 * 外部插件安装更新卸载入口
 * @param props 操作属性
 * @returns 操作入口元素
 */
export const PluginPackageActions: React.FC<PluginPackageActionsProps> = ({
  plugin,
  busy,
  onInstall,
  onUpdate,
  onUninstall,
}: PluginPackageActionsProps) => {
  // 当前窗口容器
  const { containerId } = useWindowWrapperConfigContext();
  const [mode, setMode] = useState<PackageActionMode | null>(null);
  const [sourcePath, setSourcePath] = useState('');

  /** 打开操作弹窗 */
  const openMode = useCallback((next: PackageActionMode) => {
    setSourcePath('');
    setMode(next);
  }, []);

  /** 关闭操作弹窗 */
  const closeMode = useCallback(() => {
    if (busy) {
      return;
    }
    setMode(null);
  }, [busy]);

  /** 选择插件目录 */
  const handlePickDirectory = useCallback(async () => {
    const selected = await openFileDialog(sourcePath.replaceAll('/', '\\'));
    if (selected) {
      setSourcePath(selected);
    }
  }, [sourcePath]);

  /** 选择插件压缩包 */
  const handlePickArchive = useCallback(async () => {
    const selected = await openSeleteFile(sourcePath, {
      filters: [{ name: 'Plugin package', extensions: ['zip', 'yunaext'] }],
    });
    if (selected) {
      setSourcePath(selected);
    }
  }, [sourcePath]);

  /** 提交当前操作 */
  const handleConfirm = useCallback(async () => {
    if (!mode) {
      return;
    }
    try {
      if (mode === 'install') {
        await onInstall(sourcePath.trim());
      } else if (mode === 'update' && plugin) {
        await onUpdate(plugin.manifest.id, sourcePath.trim());
      } else if (mode === 'uninstall' && plugin) {
        await onUninstall(plugin.manifest.id);
      }
      setMode(null);
    } catch {
      // 失败提示由调用方统一处理
    }
  }, [mode, onInstall, onUninstall, onUpdate, plugin, sourcePath]);

  /** 弹窗标题 */
  const title = useMemo(() => {
    if (mode === 'install') {
      return t('Install external plugin');
    }
    if (mode === 'update') {
      return t('Update external plugin');
    }
    return t('Uninstall external plugin');
  }, [mode]);

  /** 是否外部插件 */
  const external = Boolean(plugin && !plugin.manifest.builtin);

  return (
    <>
      <ActionRow>
        <DownloaderButton
          variant="primary"
          size="sm"
          disabled={busy}
          onClick={() => openMode('install')}
        >
          {t('Install plugin')}
        </DownloaderButton>
        {external ? (
          <>
            <DownloaderButton
              variant="outline"
              size="sm"
              disabled={busy}
              onClick={() => openMode('update')}
            >
              {t('Update plugin')}
            </DownloaderButton>
            <DownloaderButton
              variant="destructive"
              size="sm"
              disabled={busy}
              onClick={() => openMode('uninstall')}
            >
              {t('Uninstall plugin')}
            </DownloaderButton>
          </>
        ) : null}
      </ActionRow>
      <Modal
        open={mode !== null}
        title={title}
        okText={mode === 'uninstall' ? t('Uninstall') : t('Confirm')}
        cancelText={t('Cancel')}
        confirmLoading={busy}
        okButtonProps={{ danger: mode === 'uninstall', loading: busy }}
        cancelButtonProps={{ disabled: busy }}
        closable={!busy}
        mask={{ closable: !busy }}
        centered
        destroyOnHidden
        className="dl-confirm-modal"
        getContainer={() =>
          containerId
            ? (document.getElementById(containerId) as HTMLElement)
            : document.body
        }
        onOk={() => void handleConfirm()}
        onCancel={closeMode}
      >
        <ModalBody>
          {mode === 'uninstall' ? (
            <Notice>
              {t(
                'Uninstalling removes the package files and install record. Plugin configuration and logs stay in the local store.',
              )}
            </Notice>
          ) : (
            <>
              <Notice>
                {t(
                  'External plugins require a valid plugin.sig signature. They can contain declarative rules or QuickJS sandbox scripts. Scripts run without Node.js, file system, network or child process access unless a declared capability is granted.',
                )}
              </Notice>
              <PathRow>
                <DownloaderInput
                  value={sourcePath}
                  placeholder={t('Plugin directory, .zip or .yunaext path')}
                  onChange={(event) => setSourcePath(event.target.value)}
                />
              </PathRow>
              <ActionRow>
                <DownloaderButton
                  variant="outline"
                  size="xs"
                  disabled={busy}
                  onClick={() => void handlePickDirectory()}
                >
                  {t('Choose directory')}
                </DownloaderButton>
                <DownloaderButton
                  variant="outline"
                  size="xs"
                  disabled={busy}
                  onClick={() => void handlePickArchive()}
                >
                  {t('Choose package')}
                </DownloaderButton>
              </ActionRow>
            </>
          )}
        </ModalBody>
      </Modal>
    </>
  );
};
