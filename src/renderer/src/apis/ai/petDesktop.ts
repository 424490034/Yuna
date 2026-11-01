import { NodeIPCServerUrl } from '../../consts/request';
import { useRequest } from '../../hooks/useRequest';
import type {
  PetDesktopBounds,
  PetDesktopStatus,
  PetVoiceStatus,
} from '../../../../main/utils/routerWin/kkDesktop/types';
import type { PetSettings } from '../../../../main/utils/petDesktop/petSettings';

/** 桌宠窗口状态查询 */
export const usePetDesktopStatus = (manual = true) =>
  useRequest<PetDesktopStatus>(
    { url: NodeIPCServerUrl.PetDesktopStatus, method: 'post' },
    { manual },
  );

/** 打开桌宠窗口（不存在则创建） */
export const usePetDesktopOpen = () =>
  useRequest<PetDesktopStatus, { bounds?: PetDesktopBounds | null }>(
    { url: NodeIPCServerUrl.PetDesktopOpen, method: 'post' },
    { manual: true },
  );

/** 显示桌宠窗口（不存在则创建并前置） */
export const usePetDesktopShow = () =>
  useRequest<PetDesktopStatus, { bounds?: PetDesktopBounds | null }>(
    { url: NodeIPCServerUrl.PetDesktopShow, method: 'post' },
    { manual: true },
  );

/** 隐藏桌宠窗口 */
export const usePetDesktopHide = () =>
  useRequest<PetDesktopStatus>(
    { url: NodeIPCServerUrl.PetDesktopHide, method: 'post' },
    { manual: true },
  );

/** 关闭桌宠窗口（彻底销毁；控制中心磁贴可再次全新启动） */
export const usePetDesktopClose = () =>
  useRequest<PetDesktopStatus>(
    { url: NodeIPCServerUrl.PetDesktopClose, method: 'post' },
    { manual: true },
  );

/** 设置桌宠窗口边界（接口保留兼容） */
export const usePetDesktopBoundsSet = () =>
  useRequest<PetDesktopStatus, { bounds: PetDesktopBounds }>(
    { url: NodeIPCServerUrl.PetDesktopBoundsSet, method: 'post' },
    { manual: true },
  );

/** 更新桌宠设置（Partial 合并；返回最新全量设置） */
export const usePetSettingsUpdate = () =>
  useRequest<{ settings: PetSettings }, Partial<PetSettings>>(
    { url: NodeIPCServerUrl.PetSettingsUpdate, method: 'post' },
    { manual: true },
  );

/** 桌宠跳转 ide 会话结果 */
export interface PetFocusThreadResult {
  /** 是否受理成功 */
  ok: boolean;
  /** 失败原因 */
  error?: string;
}

/** 桌宠点击气泡跳转 ide 会话（聚焦 ide 宿主窗口并广播目标线程） */
export const usePetDesktopFocusThread = () =>
  useRequest<PetFocusThreadResult, { threadId: string }>(
    { url: NodeIPCServerUrl.PetDesktopFocusThread, method: 'post' },
    { manual: true },
  );

/** 桌宠右键跳转 ide 设置页桌宠区块（聚焦/新开主窗口并广播 openSettingsNav） */
export const usePetDesktopOpenSettings = () =>
  useRequest<PetFocusThreadResult>(
    { url: NodeIPCServerUrl.PetDesktopOpenSettings, method: 'post' },
    { manual: true },
  );

/** 桌宠语音能力自检（TTS/STT 引擎与模型就绪态，跟随 ide 语音设置） */
export const usePetVoiceStatus = () =>
  useRequest<PetVoiceStatus>({
    url: NodeIPCServerUrl.PetDesktopVoiceStatus,
    method: 'post',
  });

/** 用量报表即时构建（主进程构建后经事件桥推送窗口；看板打开时触发） */
export const usePetDesktopUsageReport = () =>
  useRequest<null>(
    { url: NodeIPCServerUrl.PetDesktopUsageReport, method: 'post' },
    { manual: true },
  );

/** 语音转写请求体（audioBase64 不含 data: 前缀） */
export interface PetSttTranscribeBody {
  /** 音频 base64 数据 */
  audioBase64: string;
  /** 音频文件名（决定临时文件扩展名） */
  audioFileName: string;
  /** ISO-639-1 语言码；自动检测时不传 */
  language?: string;
}

/** 语音转写响应体 */
export interface PetSttTranscribeResponse {
  /** 转写文本 */
  text: string;
}

/** 语音转写（ide AIAudioSTT 通道；跟随 ide 语音设置的 local/cloud 引擎） */
export const usePetSttTranscribe = () =>
  useRequest<PetSttTranscribeResponse, PetSttTranscribeBody>(
    { url: NodeIPCServerUrl.AIAudioSTT, method: 'post' },
    { manual: true },
  );

export type { PetDesktopBounds, PetDesktopStatus, PetSettings, PetVoiceStatus };
