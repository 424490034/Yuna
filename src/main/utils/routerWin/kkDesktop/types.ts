/** 桌宠窗口边界 */
export interface PetDesktopBounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** 桌宠窗口状态 */
export interface PetDesktopStatus {
  /** 窗口是否已创建 */
  exists: boolean;
  /** 窗口是否可见 */
  visible: boolean;
  /** 当前边界（未创建时为 null） */
  bounds: PetDesktopBounds | null;
}

/** 桌宠语音能力自检结果 */
export interface PetVoiceStatus {
  /** TTS（朗读）能力 */
  tts: {
    /** 引擎（system/edge/local，跟随 ide 语音设置） */
    engine: string;
    /** 是否可用（本地引擎时含模型就绪判定） */
    ok: boolean;
    /** 本地模型是否就绪（非本地引擎恒 true） */
    modelReady: boolean;
    /** 本地合成模型标识（非本地引擎缺省） */
    model?: string;
    /** 播报音量（0-100；按桌宠入口 profile 解析） */
    volume: number;
  };
  /** STT（转写）能力 */
  stt: {
    /** 引擎（local/cloud） */
    engine: string;
    /** 本地模型档位 */
    model: string;
    /** 是否可用（本地引擎时含模型与依赖判定） */
    ok: boolean;
    /** 本地模型是否就绪 */
    localReady: boolean;
    /** transformers 依赖是否存在 */
    transformersOk: boolean;
  };
}
