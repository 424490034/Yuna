import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { IpcMainKey } from '../../../../../consts/ipcRenderer';
import { useMessage } from '../../../../../hooks/useMessage';
import type { Aria2MonitorEventPayload } from '../../../../../../../main/utils/aria2/types/monitor';
import type {
  MagnetMetadataFailurePayload,
  MagnetMetadataReadyPayload,
  MagnetMetadataSettledPayload,
} from '../../../../../../../main/utils/aria2/task/magnetMetadataTypes';
import type { TorrentDuplicateConflict } from '../../../../../../../main/utils/aria2/task/btDuplicatePolicy';

/** 冲突原因文案 */
const CONFLICT_REASON_TEXT: Record<
  TorrentDuplicateConflict['reason'],
  string
> = {
  'active-info-hash': '相同种子任务正在下载中',
  'selection-mismatch': '相同种子已存在，但选择的文件不同',
  'existing-files': '目标目录已存在同名文件',
};

/** 磁力元数据选择状态 */
export interface MagnetMetadataSelectionResult {
  /** 当前待选择会话 */
  session: MagnetMetadataReadyPayload | null;
  /** 等待中的会话数量 */
  pendingCount: number;
  /** 移除会话 */
  dismiss: (gid: string) => void;
}

/**
 * 订阅磁力元数据就绪事件
 * 元数据解析完成后打开文件选择，超时或失败时给出可读提示
 * @returns 选择状态与操作
 */
export const useMagnetMetadataSelection =
  (): MagnetMetadataSelectionResult => {
    const message = useMessage();
    const [queue, setQueue] = useState<MagnetMetadataReadyPayload[]>([]);
    // 最新队列引用，供事件回调判断是否已有打开中的选择对话框
    const queueRef = useRef<MagnetMetadataReadyPayload[]>([]);
    queueRef.current = queue;

    // 移除指定会话，避免同一任务重复弹出
    const dismiss = useCallback((gid: string) => {
      setQueue((previous) => previous.filter((item) => item.gid !== gid));
    }, []);

    useEffect(() => {
      const unsubscribe = window.electron?.ipcRenderer.on(
        IpcMainKey.Aria2MonitorEvent,
        (...args: unknown[]) => {
          const payload = args[0] as Aria2MonitorEventPayload | undefined;
          if (!payload) {
            return;
          }
          if (payload.type === 'magnet-metadata-ready') {
            const ready = payload.data as MagnetMetadataReadyPayload;
            setQueue((previous) =>
              previous.some((item) => item.gid === ready.gid)
                ? previous
                : [...previous, ready],
            );
            return;
          }
          if (payload.type === 'magnet-metadata-settled') {
            const settled = payload.data as MagnetMetadataSettledPayload;
            setQueue((previous) =>
              previous.filter((item) => item.gid !== settled.gid),
            );
            if (settled.auto) {
              message.info('磁力任务已按默认选择开始下载');
            }
            return;
          }
          if (payload.type === 'magnet-metadata-timeout') {
            const timeout = payload.data as MagnetMetadataFailurePayload;
            setQueue((previous) =>
              previous.filter((item) => item.gid !== timeout.gid),
            );
            message.warning(timeout.message);
            return;
          }
          if (payload.type === 'magnet-metadata-failed') {
            const failure = payload.data as MagnetMetadataFailurePayload;
            setQueue((previous) =>
              previous.filter((item) => item.gid !== failure.gid),
            );
            message.error(failure.message);
            return;
          }
          if (
            payload.type === 'bt-duplicate-conflict' &&
            queueRef.current.length === 0
          ) {
            const conflict = payload.data as TorrentDuplicateConflict;
            message.warning(
              `任务冲突：${CONFLICT_REASON_TEXT[conflict.reason] ?? conflict.reason}`,
            );
          }
        },
      );

      return () => {
        unsubscribe?.();
      };
    }, [message]);

    const session = useMemo(() => queue[0] ?? null, [queue]);

    return {
      session,
      pendingCount: queue.length,
      dismiss,
    };
  };
