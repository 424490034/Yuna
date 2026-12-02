/**
 * petApiHub — 进程内桌宠能力登记表（渲染层内其他 feature 零网络驱动桌宠）。
 *
 * 桌宠根组件挂载时登记实现，其他 feature 经 usePetApi 取到同一份能力；
 * 未挂载（桌宠窗未打开）时读取为空，调用方据此跳过而非静默假装成功。
 */

/** 说话入参 */
export interface PetApiSayOptions {
  /** 正文 */
  text: string;
  /** 配图名（追加到气泡尾部标示） */
  image?: string;
  /** 气泡自动收起时长（毫秒；缺省不自动收起） */
  durationMs?: number;
  /** 联动动画名 */
  anim?: string;
  /** 是否念出 */
  speak?: boolean;
}

/** 单实例状态快照（与状态上报同形） */
export interface PetApiPetState {
  /** 实例 id */
  id: string;
  /** 宠物左上角窗口内 x */
  x: number;
  /** 宠物左上角窗口内 y */
  y: number;
  /** 朝向 */
  facing: 'left' | 'right';
  /** 当前动画名 */
  anim: string;
  /** 是否睡觉中 */
  sleeping: boolean;
  /** 当前气泡文案 */
  bubble: string | null;
}

/** 位置模式 */
export type PetApiPositionMode = 'direct' | 'spring' | 'line';

/** 桌宠能力门面（与对外 HTTP 通道等价语义） */
export interface PetApiFacade {
  /** 主实例说话 */
  say: (options: PetApiSayOptions) => void;
  /** 定向实例说话 */
  sayAt: (petId: string, options: PetApiSayOptions) => void;
  /** 清理指定实例气泡 */
  clearBubble: (petId: string) => void;
  /** 播放动画（返回是否可播） */
  anim: (petId: string, name: string, url?: string) => boolean;
  /** 读取某实例实时播放状态 */
  playback: (petId: string) => {
    currentTime: number;
    duration: number;
    paused: boolean;
    buffering: boolean;
    done: boolean;
  } | null;
  /** 移动（归一化坐标 0-1），返回夹取后窗口内像素坐标 */
  position: (
    petId: string,
    x: number,
    y: number,
    mode: PetApiPositionMode,
  ) => { x: number; y: number };
  /** 抛掷（角度+力度） */
  throw: (petId: string, angle: number, power: number) => boolean;
  /** 睡下（返回是否成功；未配睡姿为 false） */
  sleep: (petId: string) => boolean;
  /** 叫醒（幂等） */
  wake: (petId: string) => void;
  /** 读取全部实例状态 */
  readState: () => PetApiPetState[];
  /** 刷新余额播报 */
  refreshBalance: (petId: string) => void;
}

/** 当前登记的能力（null=桌宠窗未挂载） */
let facade: PetApiFacade | null = null;

/**
 * 登记能力门面（桌宠根组件挂载时调用；传 null 注销）
 * @param next 门面实现
 */
export function registerPetApiFacade(next: PetApiFacade | null): void {
  facade = next;
}

/**
 * 读取当前能力门面
 * @returns 门面实现；桌宠未挂载时为 null
 */
export function getPetApiFacade(): PetApiFacade | null {
  return facade;
}
