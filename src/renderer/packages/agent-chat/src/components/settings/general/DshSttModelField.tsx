/**
 * dsh 语音识别模型状态字段：展示 SenseVoice 模型准备状态 + 触发下载
 *
 * 数据链：useRequest → nodeServer dshSpeechStatus/dshSpeechPrepare；
 * dsh 辅助窗 ASR 与 IDE dsh 引擎共用该模型目录。
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { Button } from 'antd';
import { useRequest } from '../../../vendor/renderer/packages/ide/src/hooks/useRequest';
import { NodeIPCServerUrl } from '../../../vendor/renderer/packages/ide/src/consts/request';
import { useI18n } from '../../../i18n';
import {
  FieldRow,
  FieldLabel,
  FieldHint,
  ActionsRow,
} from './generalVoiceSection.styles';

/** 模型状态快照（主进程返回形状） */
interface DshSpeechStatus {
  /** 模型文件是否完整就位 */
  ready: boolean;
  /** 准备阶段 */
  phase: string;
  /** 已完成字节 */
  completedBytes?: number;
  /** 总字节 */
  totalBytes?: number;
  /** 失败信息 */
  message?: string;
}

/** 状态响应体（useRequest data 解包后） */
type DshSpeechStatusData = DshSpeechStatus & { loading?: boolean };

interface DshSttModelFieldProps {
  /** 渲染进程 shell（保留接口一致性；本字段组直接走 nodeServer） */
  shell: NonNullable<Window['yunaShell']> | null;
}

/**
 * dsh SenseVoice 模型状态行（engine=dsh 时渲染）
 */
export function DshSttModelField({ shell }: DshSttModelFieldProps) {
  void shell;
  const { t } = useI18n();
  // info 触发过准备动作（cancelled 态仅在用户操作后展示，避免初始噪音）
  const [touched, setTouched] = useState(false);
  // info 轮询 ref：稳定持有 refresh，避免 interval 反复重启
  const refreshRef = useRef<() => void>(() => undefined);

  const [statusResponse, statusFetch] = useRequest<DshSpeechStatus, Record<string, never>>(
    { url: NodeIPCServerUrl.AIAudioDshSpeechStatus, method: 'post', data: {} as Record<string, never> },
    { manual: true },
  );
  const [prepareResponse, prepareFetch] = useRequest<{ ok: boolean }, Record<string, never>>(
    { url: NodeIPCServerUrl.AIAudioDshSpeechPrepare, method: 'post', data: {} as Record<string, never> },
    { manual: true },
  );

  /** 拉取一次模型状态 */
  const refresh = useCallback(() => {
    void statusFetch({} as Record<string, never>).catch(() => undefined);
  }, [statusFetch]);
  refreshRef.current = refresh;

  // info 挂载即查 + 5s 轮询（downloading 进度自动推进；refetch 引用随响应变化，经 ref 隔离）
  useEffect(() => {
    refreshRef.current();
    const timer = window.setInterval(() => refreshRef.current(), 5000);
    return () => {
      window.clearInterval(timer);
    };
  }, []);

  /** 触发模型准备（宿主 prepare 幂等 + 按钮 loading 防重复） */
  const handlePrepare = useCallback(() => {
    if (prepareResponse.loading) {
      return;
    }
    setTouched(true);
    void prepareFetch({} as Record<string, never>)
      .catch(() => undefined)
      .finally(() => {
        refreshRef.current();
      });
  }, [prepareFetch, prepareResponse.loading]);

  /** 主进程状态载荷 */
  const status: DshSpeechStatusData | undefined = statusResponse.data;
  // info 准备按钮 loading：请求中或主进程正在下载（跨窗口一致）
  const preparing = prepareResponse.loading || (!status?.ready && status?.phase === 'downloading');

  /** 状态文案（ready/downloading/failed/unprepared/cancelled 五态） */
  const statusText = !status
    ? t('settings.general.voiceDshModelStatusUnknown')
    : status.ready
      ? t('settings.general.voiceDshModelReady')
      : status.phase === 'downloading'
        ? t('settings.general.voiceDshModelDownloading', {
            percent:
              status.totalBytes && status.totalBytes > 0
                ? Math.min(
                    100,
                    Math.round(((status.completedBytes ?? 0) / status.totalBytes) * 100),
                  )
                : 0,
          })
        : status.phase === 'failed'
          ? t('settings.general.voiceDshModelFailed', { message: status.message ?? '' })
          : touched && status.phase === 'cancelled'
            ? t('settings.general.voiceDshModelFailed', {
                message: t('settings.general.voiceDshModelCancelled'),
              })
            : t('settings.general.voiceDshModelUnprepared');

  return (
    <FieldRow>
      <FieldLabel>{t('settings.general.voiceDshModelLabel')}</FieldLabel>
      <FieldHint>{statusText}</FieldHint>
      <ActionsRow>
        <Button
          size="small"
          className="ref-settings-inline-btn"
          loading={preparing}
          disabled={Boolean(status?.ready)}
          onClick={handlePrepare}
        >
          {status?.ready
            ? t('settings.general.voiceDshModelReady')
            : t('settings.general.voiceDshModelPrepare')}
        </Button>
      </ActionsRow>
    </FieldRow>
  );
}
