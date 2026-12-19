/**
 * dsh 语音模型状态/准备接口
 *
 * status：返回 SenseVoice 模型就绪判定 + 宿主 speechToText 服务快照（下载进度/失败信息）；
 * prepare：转发宿主 speechToText.prepare（幂等，重复触发安全）。
 *
 * 设置页「语音输入 → dsh 引擎」模型行消费；dsh 辅助窗 ASR 与 IDE dsh 引擎共用该模型目录。
 */
import type { LogicFuncProps } from '../../../router';
import {
  cancelDshSpeechPreparation,
  createDshSpeechService,
  isDshAsrModelReady,
} from '../../../../aiRuntime/ide/plugins/cordis/services/dshSpeechService';

/** 状态响应形状 */
export interface DshSpeechStatusResponse {
  /** 模型文件是否完整就位 */
  ready: boolean;
  /** 准备阶段（unprepared/downloading/ready/failed/cancelled） */
  phase: string;
  /** 已完成字节 */
  completedBytes?: number;
  /** 总字节 */
  totalBytes?: number;
  /** 失败信息 */
  message?: string;
}

/** 共享 speech 服务实例（status/prepare 复用同一状态） */
const speechService = createDshSpeechService();

/** dsh 语音模型状态查询 */
export default async function dshSpeechStatus(
  requestData: LogicFuncProps<DshSpeechStatusResponse, Record<string, unknown>>,
): Promise<DshSpeechStatusResponse> {
  void requestData;
  const snapshot = speechService.snapshot();
  const provider = snapshot.providers[0];
  return {
    ready: isDshAsrModelReady(),
    phase: provider.preparation.phase,
    ...(provider.preparation.completedBytes !== undefined
      ? { completedBytes: provider.preparation.completedBytes }
      : {}),
    ...(provider.preparation.totalBytes !== undefined
      ? { totalBytes: provider.preparation.totalBytes }
      : {}),
    ...(provider.preparation.message !== '' ? { message: provider.preparation.message } : {}),
  };
}

/** dsh 语音模型准备（prepare 幂等；完成后 status 轮询自动读到 ready） */
export async function dshSpeechPrepare(
  requestData: LogicFuncProps<{ ok: boolean }, Record<string, unknown>>,
): Promise<{ ok: boolean }> {
  void requestData;
  speechService.prepare('sensevoice-local');
  return { ok: true };
}

/** dsh 语音模型准备取消（下载中可中断；供诊断/设置页后续扩展） */
export async function dshSpeechCancel(
  requestData: LogicFuncProps<{ ok: boolean }, Record<string, unknown>>,
): Promise<{ ok: boolean }> {
  void requestData;
  cancelDshSpeechPreparation();
  return { ok: true };
}
