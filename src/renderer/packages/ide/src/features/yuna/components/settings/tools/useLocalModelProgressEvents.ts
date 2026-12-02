// info 本地模型下载进度事件桥：主进程进度事件 → 500ms 合帧状态快照 + 有界兜底轮询
// info 与本地模型状态 Hook 拆开维护，避免状态文件持续膨胀

import { useEffect, useRef } from 'react';
import {
  DEFAULT_LOCAL_TTS_MODEL,
  type LocalSttTier,
} from '../../../../../../../../../shared/ide/localVoiceModels';
import { IpcMainKey } from '../../../../../../../../../main/consts';
import { createFrameCoalescer } from '../../../utils/frameCoalescer';
import type { TtsModelChoice } from '../../../utils/ttsEngineSettings';
import { DOWNLOAD_FALLBACK_MS, buildQuery } from './localModelsModel';
import type {
  LocalModelKind,
  LocalModelQuery,
  LocalModelStatus,
  LocalModelStatusPayload,
} from './localModels.types';

/** 合法模型种类集合（IPC 载荷运行时校验） */
const LOCAL_MODEL_KINDS: readonly LocalModelKind[] = [
  'embedding',
  'ocr',
  'stt',
  'tts',
  'ffmpeg',
];

/** 收窄未知值为合法模型种类 */
function isLocalModelKind(value: unknown): value is LocalModelKind {
  return typeof value === 'string' && (LOCAL_MODEL_KINDS as readonly string[]).includes(value);
}

/** 主进程下载进度 IPC 载荷（与主进程 LocalModelDownloadIpcPayload 同形） */
interface LocalModelDownloadEvent {
  model?: unknown;
  status?: unknown;
  percent?: unknown;
  loaded?: unknown;
  total?: unknown;
  bytesPerSecond?: unknown;
  etaSeconds?: unknown;
  mirror?: unknown;
  attempt?: unknown;
}

/** 把下载进度事件归一化为状态快照（非法结构返回 null） */
function toStatusPayload(event: LocalModelDownloadEvent): LocalModelStatusPayload | null {
  if (typeof event.status !== 'string' || typeof event.percent !== 'number') {
    return null;
  }
  return {
    status: event.status as LocalModelStatus,
    progress: event.percent,
    ...(typeof event.loaded === 'number' ? { loaded: event.loaded } : {}),
    ...(typeof event.total === 'number' ? { total: event.total } : {}),
    ...(typeof event.bytesPerSecond === 'number'
      ? { bytesPerSecond: event.bytesPerSecond }
      : {}),
    ...(typeof event.etaSeconds === 'number' ? { etaSeconds: event.etaSeconds } : {}),
    ...(typeof event.mirror === 'string' ? { mirror: event.mirror } : {}),
    ...(typeof event.attempt === 'number' ? { attempt: event.attempt } : {}),
  };
}

/**
 * 订阅主进程本地模型下载进度事件，并按 500ms 合帧写入状态快照。
 * @param applySnapshot 状态落地函数（保持稳定引用）
 */
export function useLocalModelProgressEvents(
  applySnapshot: (kind: LocalModelKind, payload: LocalModelStatusPayload) => void,
): void {
  useEffect(() => {
    const ipc = window.electron?.ipcRenderer;
    if (!ipc?.on) {
      return undefined;
    }
    /** 待落地的各模型最新快照（同合帧窗口内按模型覆盖保留最新） */
    const pending = new Map<LocalModelKind, LocalModelStatusPayload>();
    /** 合帧落盘器 */
    const coalescer = createFrameCoalescer({
      delayMs: 500,
      run: () => {
        const entries = [...pending.entries()];
        pending.clear();
        for (const [kind, payload] of entries) {
          applySnapshot(kind, payload);
        }
      },
    });
    const unsubscribe = ipc.on(
      IpcMainKey.LocalModelDownloadProgress,
      (payload: unknown) => {
        const event = payload as LocalModelDownloadEvent | undefined;
        if (!event || !isLocalModelKind(event.model)) {
          return;
        }
        const next = toStatusPayload(event);
        if (!next) {
          return;
        }
        pending.set(event.model, next);
        coalescer.schedule();
      },
    );
    return () => {
      unsubscribe?.();
      coalescer.dispose();
    };
  }, [applySnapshot]);
}

/** 下载中兜底轮询入参 */
export interface LocalModelDownloadFallbackOptions {
  /** 正在下载的模型集合 */
  downloadingKinds: Set<LocalModelKind>;
  /** 语音识别档位 */
  sttTier: LocalSttTier;
  /** 语音合成模型选择 */
  ttsModel: TtsModelChoice;
  /** 单模型状态刷新器 */
  refresh: (query: LocalModelQuery) => Promise<void>;
}

/**
 * 下载中保留低频兜底轮询（进度事件到达即时刷新），全部结束后自动停止。
 * @param options 下载集合、语音参数与刷新器
 */
export function useLocalModelDownloadFallback(options: LocalModelDownloadFallbackOptions): void {
  const { downloadingKinds, sttTier, ttsModel, refresh } = options;
  /** 最新刷新器引用（避免每个渲染重建定时器） */
  const refreshRef = useRef(refresh);
  refreshRef.current = refresh;

  useEffect(() => {
    if (downloadingKinds.size === 0) {
      return undefined;
    }
    /** 串行轮询占用标记：共享 useRequest 实例并发会互相取消 */
    let polling = false;
    /** 一轮兜底刷新 */
    const tick = async (): Promise<void> => {
      if (polling) {
        return;
      }
      polling = true;
      try {
        /** Edge 在线模型不参与本地状态查询 */
        const localModel = ttsModel === 'edge' ? DEFAULT_LOCAL_TTS_MODEL : ttsModel;
        for (const kind of downloadingKinds) {
          try {
            // eslint-disable-next-line no-await-in-loop
            await refreshRef.current(buildQuery(kind, sttTier, localModel));
          } catch {
            // info 单个模型轮询失败不影响其余模型
          }
        }
      } finally {
        polling = false;
      }
    };
    const timer = window.setInterval(() => {
      void tick();
    }, DOWNLOAD_FALLBACK_MS);
    return () => window.clearInterval(timer);
  }, [downloadingKinds, sttTier, ttsModel]);
}
