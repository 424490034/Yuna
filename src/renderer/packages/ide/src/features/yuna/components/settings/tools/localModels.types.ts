// info 本地模型管理共享类型定义

import type {
  LocalSttTier,
  LocalTtsModelId,
} from '../../../../../../../../../shared/ide/localVoiceModels';
import type { TtsModelChoice } from '../../../utils/ttsEngineSettings';

/** 本地模型种类 */
export type LocalModelKind = 'embedding' | 'ocr' | 'stt' | 'tts' | 'ffmpeg';

/** 本地模型状态标识（online=Edge 在线模型，无需下载） */
export type LocalModelStatus =
  | 'not_downloaded'
  | 'downloading'
  | 'ready'
  | 'error'
  | 'unsupported'
  | 'online'
  | 'needs_config';

/** 本地模型状态查询入参 */
export interface LocalModelQuery {
  /** 模型种类 */
  kind: LocalModelKind;
  /** 语音识别档位 */
  tier?: LocalSttTier;
  /** 语音合成模型标识 */
  modelId?: LocalTtsModelId;
}

/** 本地模型状态响应 */
export interface LocalModelStatusPayload {
  /** 状态标识 */
  status: LocalModelStatus;
  /** 下载进度百分比 */
  progress?: number;
  /** 已下载字节 */
  loaded?: number;
  /** 文件总字节 */
  total?: number;
  /** 实时速率（字节/秒） */
  bytesPerSecond?: number;
  /** 预计剩余秒数 */
  etaSeconds?: number;
  /** 当前镜像 URL */
  mirror?: string;
  /** 当前镜像内的重试次数 */
  attempt?: number;
  /** 是否登记了外部目录 */
  external?: boolean;
  /** 是否由整合包接管 */
  pack?: boolean;
  /** 真实来源（仅 ffmpeg 运行时返回） */
  source?: string;
  /** 最近一次下载失败原因 */
  error?: string;
}

/** 删除本地模型响应 */
export interface LocalModelRemovePayload {
  /** 是否删除成功 */
  removed: boolean;
}

/** 外部目录导入入参 */
export interface LocalModelImportPayload extends LocalModelQuery {
  /** 用户选择的目录 */
  dir: string;
}

/** 外部目录导入结果 */
export interface LocalModelExternalImportResult {
  /** 是否登记成功 */
  ok: boolean;
  /** 登记后使用的目录 */
  dir?: string;
  /** 缺失文件 */
  missing: string[];
  /** 失败原因 */
  error?: string;
}

/** 清除外部目录结果 */
export interface LocalModelClearExternalPayload {
  /** 是否受理成功 */
  ok: boolean;
  /** 是否清除了登记 */
  removed: boolean;
}

/** 本地模型设置 */
export interface LocalModelSettingsPayload {
  /** HuggingFace 兼容镜像地址 */
  hfMirror: string;
}

/** 卡片状态展示配置 */
export interface LocalModelStatusDisplay {
  /** 状态文案 */
  label: string;
  /** 状态徽标样式类 */
  className: string;
}

/** 本地模型管理返回值 */
export interface LocalModelsController {
  /** 各模型状态 */
  statuses: Record<LocalModelKind, LocalModelStatus>;
  /** 各模型进度 */
  progress: Record<LocalModelKind, number>;
  /** 各模型进度详情（速度/总量/剩余时间） */
  progressInfo: Record<LocalModelKind, LocalModelStatusPayload | null>;
  /** 下载中的模型集合 */
  downloadingKinds: Set<LocalModelKind>;
  /** 各模型是否登记外部目录 */
  externalKinds: Record<LocalModelKind, boolean>;
  /** STT 档位 */
  sttTier: LocalSttTier;
  /** TTS 模型（本地模型或 Edge 在线） */
  ttsModel: TtsModelChoice;
  /** 下载源输入值 */
  mirrorInput: string;
  /** 下载源保存中 */
  mirrorSaving: boolean;
  /** TTS 引擎设置保存中 */
  ttsEngineSaving: boolean;
  /** 更新下载源输入 */
  setMirrorInput: (value: string) => void;
  /** 重新查询全部模型状态 */
  refreshAll: () => Promise<void>;
  /** 保存下载源 */
  saveMirror: () => Promise<void>;
  /** 切换 STT 档位 */
  changeSttTier: (tier: LocalSttTier) => Promise<void>;
  /** 切换 TTS 模型（本地模型或 Edge 在线） */
  changeTtsModel: (model: TtsModelChoice) => Promise<void>;
  /** 下载模型 */
  download: (kind: LocalModelKind) => Promise<void>;
  /** 取消下载 */
  cancel: (kind: LocalModelKind) => Promise<void>;
  /** 删除模型 */
  remove: (kind: LocalModelKind) => Promise<void>;
  /** 手动重置（中断下载并清理残留） */
  reset: (kind: LocalModelKind) => Promise<void>;
  /** 选择并登记外部目录 */
  importExternal: (kind: LocalModelKind) => Promise<void>;
  /** 清除外部目录登记 */
  clearExternal: (kind: LocalModelKind) => Promise<void>;
}
