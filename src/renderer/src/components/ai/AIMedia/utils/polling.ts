import { extractAssets, extractFailReason, extractStatusText } from './extract';

export type PollingOptions = {
  remoteTaskId: string;
  poll: (remoteTaskId: string) => Promise<unknown>;
  onUpdate: (data: unknown) => void;
  onSuccess: (data: unknown) => void;
  onError: (error: unknown) => void;
  onFinally?: () => void;
  maxAttempts?: number;
  successStatusText?: string;
  successProgressText?: string;
};

const isFailedStatus = (statusText?: string) => {
  if (!statusText) return false;
  const normalized = statusText.toLowerCase();
  if (normalized === 'failed' || normalized === 'error') return true;
  if (normalized.includes('fail')) return true;
  if (normalized.includes('error')) return true;
  if (normalized.includes('cancel')) return true;
  if (normalized.includes('reject')) return true;
  return false;
};

const isSuccessStatus = (statusText?: string) => {
  if (!statusText) return false;
  const normalized = statusText.toLowerCase();
  if (normalized === 'completed') return true;
  if (normalized === 'success') return true;
  if (normalized === 'succeed') return true;
  if (normalized === 'succeeded') return true;
  if (normalized === 'done') return true;
  if (normalized === 'finished') return true;
  if (normalized.includes('complete')) return true;
  return false;
};

const isDoneProgress = (progressText?: string) => {
  if (!progressText) return false;
  const normalized = progressText.trim();
  if (normalized === '100%') return true;
  if (normalized === '100') return true;
  return false;
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null;

const asString = (value: unknown): string | undefined =>
  typeof value === 'string' ? value : undefined;

const asNumber = (value: unknown): number | undefined =>
  typeof value === 'number' && Number.isFinite(value) ? value : undefined;

const extractProgressText = (data: unknown): string | undefined => {
  if (!isRecord(data)) return undefined;
  const dataRecord = isRecord(data.data) ? data.data : undefined;
  const resultRecord = isRecord(data.result) ? data.result : undefined;
  const taskRecord = isRecord(data.task) ? data.task : undefined;

  const candidates: Array<unknown> = [
    data.progress,
    data.percent,
    data.progressPercent,
    data.percentage,
    dataRecord?.progress,
    dataRecord?.percent,
    dataRecord?.progressPercent,
    dataRecord?.percentage,
    resultRecord?.progress,
    resultRecord?.percent,
    resultRecord?.progressPercent,
    resultRecord?.percentage,
    taskRecord?.progress,
    taskRecord?.percent,
    taskRecord?.progressPercent,
    taskRecord?.percentage,
  ];

  for (const c of candidates) {
    const s = asString(c);
    if (s) return s;
    const n = asNumber(c);
    if (typeof n === 'number') {
      if (n === 100) return '100%';
      return `${n}%`;
    }
  }
  return undefined;
};

export const startPolling = ({
  remoteTaskId,
  poll,
  onUpdate,
  onSuccess,
  onError,
  onFinally,
  maxAttempts = 60,
  successStatusText,
  successProgressText,
}: PollingOptions) => {
  let attempt = 0;
  let canceled = false;

  const cancel = () => {
    canceled = true;
    onFinally?.();
  };

  const loop = async () => {
    if (canceled) return;
    attempt += 1;
    try {
      const data = await poll(remoteTaskId);
      if (canceled) return;
      onUpdate(data);

      const statusText = extractStatusText(data);
      if (successStatusText) {
        const progressText = extractProgressText(data);
        const normalizedExpected = successStatusText.toLowerCase();
        const normalizedStatus = statusText?.toLowerCase();
        if (
          (normalizedStatus && normalizedStatus === normalizedExpected) ||
          (successProgressText && progressText === successProgressText)
        ) {
          onSuccess(data);
          cancel();
          return;
        }

        const assets = extractAssets(data);
        if (
          assets.images.length > 0 ||
          assets.videoUrl ||
          (assets.audioUrls && assets.audioUrls.length > 0)
        ) {
          onSuccess(data);
          cancel();
          return;
        }

        if (isSuccessStatus(statusText)) {
          onSuccess(data);
          cancel();
          return;
        }
      } else {
        const assets = extractAssets(data);
        if (
          assets.images.length > 0 ||
          assets.videoUrl ||
          (assets.audioUrls && assets.audioUrls.length > 0)
        ) {
          onSuccess(data);
          cancel();
          return;
        }

        const progressText = extractProgressText(data);
        if (isSuccessStatus(statusText) && isDoneProgress(progressText)) {
          onSuccess(data);
          cancel();
          return;
        }
      }

      if (isFailedStatus(statusText)) {
        const failReason = extractFailReason(data);
        onError(new Error(failReason || statusText || 'failed'));
        cancel();
        return;
      }

      if (attempt >= maxAttempts) {
        onError(new Error('轮询超时'));
        cancel();
        return;
      }

      const delay = Math.min(3000, 1200 + attempt * 60);
      setTimeout(loop, delay);
    } catch (e) {
      onError(e);
      cancel();
    }
  };

  loop();

  return cancel;
};
