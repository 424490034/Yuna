/**
 * 全局更新提示组件
 * 监听 update store 状态，在设置页之外以弹窗卡片提示用户发现新版本 / 下载完成
 */
import { useEffect, useRef } from 'react';
import { message } from 'antd';
import { useUpdateStore } from '../../stores/update';
import { UpdateToast } from './UpdateToast';

const AVAILABLE_TOAST_ID = 'yuan-update-available';
const DOWNLOADED_TOAST_ID = 'yuan-update-downloaded';

/**
 * 全局更新提示组件
 * 仅响应 store 状态变化，通过 antd message 展示用户操作入口
 */
export function UpdateNotifier() {
  const status = useUpdateStore((state) => state.status);
  const updateInfo = useUpdateStore((state) => state.updateInfo);
  const downloadUpdate = useUpdateStore((state) => state.downloadUpdate);
  const installUpdate = useUpdateStore((state) => state.installUpdate);
  const lastAvailableVersionRef = useRef<string | null>(null);
  const lastDownloadedVersionRef = useRef<string | null>(null);

  useEffect(() => {
    const version = updateInfo?.version || '未知版本';
    const dismissLabel = '稍后';

    if (status !== 'available') {
      message.destroy(AVAILABLE_TOAST_ID);
      lastAvailableVersionRef.current = null;
    }

    if (status !== 'downloaded') {
      message.destroy(DOWNLOADED_TOAST_ID);
      lastDownloadedVersionRef.current = null;
    }

    if (status === 'available') {
      if (lastAvailableVersionRef.current === version) return;
      lastAvailableVersionRef.current = version;

      message.open({
        key: AVAILABLE_TOAST_ID,
        duration: 0,
        content: (
          <UpdateToast
            variant="available"
            title="发现新版本"
            description={`新版本 ${version} 可用，是否现在下载？`}
            primaryActionLabel="下载"
            dismissLabel={dismissLabel}
            onPrimaryAction={() => {
              message.destroy(AVAILABLE_TOAST_ID);
              lastAvailableVersionRef.current = null;
              void downloadUpdate();
            }}
            onDismiss={() => {
              message.destroy(AVAILABLE_TOAST_ID);
            }}
          />
        ),
      });
      return;
    }

    if (status === 'downloaded') {
      if (lastDownloadedVersionRef.current === version) return;
      lastDownloadedVersionRef.current = version;

      message.open({
        key: DOWNLOADED_TOAST_ID,
        duration: 0,
        content: (
          <UpdateToast
            variant="downloaded"
            title="更新已就绪"
            description={`版本 ${version} 已下载完成，是否立即安装？`}
            primaryActionLabel="立即安装"
            dismissLabel={dismissLabel}
            onPrimaryAction={() => {
              message.destroy(DOWNLOADED_TOAST_ID);
              lastDownloadedVersionRef.current = null;
              installUpdate();
            }}
            onDismiss={() => {
              message.destroy(DOWNLOADED_TOAST_ID);
            }}
          />
        ),
      });
    }
  }, [downloadUpdate, installUpdate, status, updateInfo?.version]);

  return null;
}

export default UpdateNotifier;
