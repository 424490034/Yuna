/**
 * 顶栏常驻下载胶囊：显示进行中/暂停任务数，点击打开下载管理弹窗。
 */
import { useEffect, useState } from 'react';
import type { ReactElement } from 'react';
import { DownloadOutlined } from '@ant-design/icons';
import type { LocalLlmModelDownloadStatus } from '../../../../../../../../shared/localLlm/contracts';
import { localLlmApi } from '../../apis/localLlmApi';
import { useLocalLlmT } from '../../i18n/useLocalLlmT';
import { DownloadManagerDialog } from './DownloadManagerDialog';
import { BadgeButton } from './downloadCenterStyled';

// 顶栏下载胶囊
export function DownloadBadge(): ReactElement {
  // 界面文案翻译函数
  const t = useLocalLlmT();
  // 弹窗开关
  const [open, setOpen] = useState(false);
  // 当前任务列表
  const [tasks, setTasks] = useState<LocalLlmModelDownloadStatus[]>([]);

  // 每 3 秒轮询一次用于顶栏角标（普通 POST 短请求，非长连接）
  useEffect(() => {
    let cancelled = false;
    const pull = async (): Promise<void> => {
      try {
        const list = await localLlmApi.listDownloads();
        if (!cancelled) {
          setTasks(list);
        }
      } catch {
        // 忽略角标轮询失败
      }
    };
    void pull();
    const timer = setInterval(() => {
      void pull();
    }, 3000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, []);

  // 未完成（下载中/排队/暂停/校验）任务数
  const pendingCount = tasks.filter((t) => t.state !== 'done' && t.state !== 'failed' && t.state !== 'cancelled').length;

  return (
    <>
      <BadgeButton
        type="button"
        $active={pendingCount > 0}
        title={t('llm.打开下载管理（查看进度、暂停与断点续传）')}
        aria-label={t('llm.打开下载管理')}
        onClick={() => setOpen(true)}
      >
        <DownloadOutlined />
        {pendingCount > 0 ? <span>{pendingCount}</span> : null}
      </BadgeButton>
      {open ? <DownloadManagerDialog open={true} onClose={() => setOpen(false)} /> : null}
    </>
  );
}
