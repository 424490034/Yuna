// info GPT-SoVITS 状态与动作 Hook
// info 聚合引擎、音色与训练动作，并在安装期间轮询状态

import { useCallback, useEffect, useRef, useState } from 'react';
import { message } from 'antd';
import type {
  GptSovitsQuickSynthResult,
  GptSovitsStatusPayload,
  GptSovitsTrainStatus,
  GptSovitsVoiceList,
  GptSovitsWeightsScan,
} from '../../../../../../../../../../shared/ide/gptsovits';
import { useGptSovitsAction } from '../../../../apis/gptsovits';
import { useI18n } from '../../../../i18n';

/** 安装轮询间隔 */
const INSTALL_POLL_INTERVAL_MS = 1000;

/** 安装阶段集合 */
const ACTIVE_PHASES = new Set(['manifest', 'downloading', 'verifying', 'extracting']);

/** 判断负载是否为聚合状态 */
function isStatusPayload(value: unknown): value is GptSovitsStatusPayload {
  return value !== null && typeof value === 'object' && 'engine' in value && 'voices' in value;
}

/** GPT-SoVITS 控制器 */
export interface GptSovitsController {
  /** 聚合状态 */
  status: GptSovitsStatusPayload | null;
  /** 当前动作 */
  busy: string;
  /** 刷新状态 */
  refresh: () => Promise<void>;
  /** 安装引擎 */
  installEngine: () => Promise<void>;
  /** 使用已有引擎目录 */
  useEngineDir: (engineDir: string) => Promise<void>;
  /** 设置引擎目录 */
  setEngineDir: (engineDir: string) => Promise<void>;
  /** 扫描权重 */
  scanWeights: (dir: string) => Promise<GptSovitsWeightsScan>;
  /** 新增音色 */
  addVoice: (input: Record<string, unknown>) => Promise<GptSovitsVoiceList>;
  /** 更新音色 */
  updateVoice: (input: Record<string, unknown>) => Promise<GptSovitsVoiceList>;
  /** 删除音色 */
  removeVoice: (id: string) => Promise<GptSovitsVoiceList>;
  /** 设为默认音色 */
  setDefaultVoice: (id: string) => Promise<GptSovitsVoiceList>;
  /** 试听音色 */
  previewVoice: (id: string, text?: string) => Promise<void>;
  /** 保存运行配置 */
  saveConfig: (patch: Record<string, unknown>) => Promise<void>;
  /** 卸载显存 */
  unloadService: () => Promise<void>;
  /** 重启服务 */
  restartService: () => Promise<void>;
  /** 暂停播放 */
  pauseService: () => Promise<void>;
  /** 继续播放 */
  resumeService: () => Promise<void>;
  /** 预热模型 */
  warmupService: () => Promise<void>;
  /** 打开服务日志（资源管理器定位） */
  openServiceLog: () => Promise<void>;
  /** 快捷语音生成 */
  quickSynthesize: (payload: {
    text: string;
    voiceId: string;
    speed: number;
    outputDir: string;
  }) => Promise<GptSovitsQuickSynthResult>;
  /** 试听生成文件 */
  quickPlay: (path: string) => Promise<void>;
  /** 打开生成目录 */
  quickOpenDir: (dir: string) => Promise<void>;
  /** 读取文本文件为合成源 */
  quickReadText: (path: string) => Promise<{ text: string }>;
  /** 识别参考音频 */
  transcribeRef: (path: string) => Promise<{ text: string; engine: 'local' | 'cloud' }>;
  /** 查询训练素材时长 */
  trainDuration: (files: string[]) => Promise<{ seconds: number; files: number; unknown: number; skipped: boolean }>;
  /** 保存录音 */
  saveRecording: (dataBase64: string, name: string) => Promise<{ path: string }>;
  /** 训练状态 */
  trainStatus: () => Promise<GptSovitsTrainStatus>;
  /** 训练日志 */
  trainLog: (offset: number, limit: number) => Promise<{ text?: string; offset?: number }>;
  /** 开始训练 */
  trainStart: (payload: Record<string, unknown>) => Promise<void>;
  /** 取消训练 */
  trainCancel: () => Promise<void>;
}

/**
 * GPT-SoVITS 状态与动作 Hook
 */
export function useGptSovits(): GptSovitsController {
  const { t } = useI18n();
  const [status, setStatus] = useState<GptSovitsStatusPayload | null>(null);
  const [busy, setBusy] = useState('');
  const [, requestAction] = useGptSovitsAction();
  const requestRef = useRef(requestAction);
  requestRef.current = requestAction;

  /** 执行动作并按需回填状态 */
  const run = useCallback(
    async <T,>(action: string, payload?: Record<string, unknown>): Promise<T> => {
      setBusy(action);
      try {
        const response = await requestRef.current({ data: { action, ...(payload ? { payload } : {}) } });
        const body = response.data;
        if (!body?.ok) {
          const error = body?.error ?? t('settings.gptsovits.actionFailed');
          message.error(error);
          throw new Error(error);
        }
        const data = body.data;
        if (isStatusPayload(data)) {
          setStatus(data);
        }
        return data as T;
      } finally {
        setBusy('');
      }
    },
    [t],
  );

  /** 刷新聚合状态 */
  const refresh = useCallback(async (): Promise<void> => {
    await run<GptSovitsStatusPayload>('status');
  }, [run]);

  /** 挂载时拉取一次状态 */
  const refreshRef = useRef(refresh);
  refreshRef.current = refresh;
  useEffect(() => {
    void refreshRef.current().catch(() => undefined);
  }, []);

  /** 安装期间轮询 */
  const phase = status?.download.phase;
  useEffect(() => {
    if (!phase || !ACTIVE_PHASES.has(phase)) return undefined;
    const timer = window.setInterval(() => {
      void refreshRef.current().catch(() => undefined);
    }, INSTALL_POLL_INTERVAL_MS);
    return () => window.clearInterval(timer);
  }, [phase]);

  return {
    status,
    busy,
    refresh,
    installEngine: useCallback(async () => {
      await run('engine-install');
    }, [run]),
    useEngineDir: useCallback(async (engineDir) => {
      await run('engine-use-dir', { engineDir });
    }, [run]),
    setEngineDir: useCallback(async (engineDir) => {
      await run('engine-path', { engineDir });
    }, [run]),
    scanWeights: useCallback(
      async (dir: string) => run<GptSovitsWeightsScan>('scan-weights', { dir }),
      [run],
    ),
    addVoice: useCallback(
      async (input) => run<GptSovitsVoiceList>('voice-add', input),
      [run],
    ),
    updateVoice: useCallback(
      async (input) => run<GptSovitsVoiceList>('voice-update', input),
      [run],
    ),
    removeVoice: useCallback(
      async (id: string) => run<GptSovitsVoiceList>('voice-remove', { id }),
      [run],
    ),
    setDefaultVoice: useCallback(
      async (id: string) => run<GptSovitsVoiceList>('voice-default', { id }),
      [run],
    ),
    previewVoice: useCallback(
      async (id, text) => {
        await run('voice-preview', { id, ...(text ? { text } : {}) });
      },
      [run],
    ),
    saveConfig: useCallback(
      async (patch) => {
        await run('config-save', patch);
      },
      [run],
    ),
    unloadService: useCallback(async () => {
      await run('service-unload');
    }, [run]),
    restartService: useCallback(async () => {
      await run('service-restart');
    }, [run]),
    pauseService: useCallback(async () => {
      await run('service-pause');
    }, [run]),
    resumeService: useCallback(async () => {
      await run('service-resume');
    }, [run]),
    warmupService: useCallback(async () => {
      await run('service-warmup');
    }, [run]),
    openServiceLog: useCallback(async () => {
      await run('service-open-log');
    }, [run]),
    quickSynthesize: useCallback(
      async (payload) =>
        run<GptSovitsQuickSynthResult>('quick-synthesize', payload as Record<string, unknown>),
      [run],
    ),
    quickPlay: useCallback(
      async (path) => {
        await run('quick-play', { path });
      },
      [run],
    ),
    quickOpenDir: useCallback(
      async (dir) => {
        await run('quick-open-dir', { dir });
      },
      [run],
    ),
    quickReadText: useCallback(
      async (path) => run<{ text: string }>('quick-read-text', { path }),
      [run],
    ),
    transcribeRef: useCallback(
      async (path: string) =>
        run<{ text: string; engine: 'local' | 'cloud' }>('transcribe-ref', { path }),
      [run],
    ),
    trainDuration: useCallback(
      async (files: string[]) =>
        run<{ seconds: number; files: number; unknown: number; skipped: boolean }>(
          'train-duration',
          { files },
        ),
      [run],
    ),
    saveRecording: useCallback(
      async (dataBase64: string, name: string) =>
        run<{ path: string }>('save-recording', { dataBase64, name }),
      [run],
    ),
    trainStatus: useCallback(
      async () => run<GptSovitsTrainStatus>('train-status'),
      [run],
    ),
    trainLog: useCallback(
      async (offset, limit) => run<{ text?: string; offset?: number }>('train-log', { offset, limit }),
      [run],
    ),
    trainStart: useCallback(
      async (payload) => {
        await run('train-start', payload);
      },
      [run],
    ),
    trainCancel: useCallback(async () => {
      await run('train-cancel');
    }, [run]),
  };
}
