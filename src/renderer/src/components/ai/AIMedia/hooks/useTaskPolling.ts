import { useCallback, useEffect, useMemo, useRef } from 'react';
import { extractAssets, extractStatusText } from '../utils/extract';

export type TaskPollingParams = {
  enabled: boolean;
  taskId?: string;
  pollOnce: (taskId: string) => Promise<unknown>;
  onUpdate: (data: unknown) => void;
  onDone: (data: unknown) => void;
  onError: (error: unknown) => void;
};

const isDoneStatus = (status?: string) => {
  if (!status) return false;
  const normalized = status.toLowerCase();
  return (
    normalized === 'success' ||
    normalized === 'succeed' ||
    normalized === 'completed' ||
    normalized === 'done' ||
    normalized === 'failed' ||
    normalized === 'error'
  );
};

export const useTaskPolling = ({
  enabled,
  taskId,
  pollOnce,
  onUpdate,
  onDone,
  onError,
}: TaskPollingParams) => {
  const latestHandlersRef = useRef({
    onUpdate,
    onDone,
    onError,
  });

  useEffect(() => {
    latestHandlersRef.current = { onUpdate, onDone, onError };
  }, [onDone, onError, onUpdate]);

  const canPoll = useMemo(() => enabled && Boolean(taskId), [enabled, taskId]);

  const run = useCallback(async () => {
    if (!taskId) return;

    let attempt = 0;
    const maxAttempts = 60;

    const loop = async () => {
      attempt += 1;
      try {
        const data = await pollOnce(taskId);
        latestHandlersRef.current.onUpdate(data);

        const statusText = extractStatusText(data);
        const assets = extractAssets(data);
        const doneByAsset = Boolean(assets.videoUrl || assets.images.length > 0);

        if (isDoneStatus(statusText) || doneByAsset || attempt >= maxAttempts) {
          latestHandlersRef.current.onDone(data);
          return;
        }

        const delay = Math.min(3000, 1200 + attempt * 60);
        setTimeout(loop, delay);
      } catch (e) {
        latestHandlersRef.current.onError(e);
      }
    };

    loop();
  }, [pollOnce, taskId]);

  // info 用 ref 稳定持有最新 run：pollOnce 若来自 useRequest（每次请求后重建引用），
  // info 直接依赖 run 会让 effect 每帧重跑并重复启动轮询 loop，造成并发轮询风暴
  const runRef = useRef(run);
  runRef.current = run;

  useEffect(() => {
    if (!canPoll) return;
    void runRef.current();
  }, [canPoll]);
};

