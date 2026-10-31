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
