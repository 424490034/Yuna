/** 限速计划配置 */
export interface SpeedScheduleConfig {
  /** 是否启用 */
  enable: boolean;
  /** 开始时间 HH:mm */
  start: string;
  /** 结束时间 HH:mm */
  end: string;
  /** 计划下载限速（字节/秒） */
  downloadLimit: number;
  /** 计划上传限速（字节/秒） */
  uploadLimit: number;
}

/** 限速计划状态 */
export interface SpeedScheduleState {
  /** 配置是否有效 */
  enabled: boolean;
  /** 当前是否处于生效时段 */
  active: boolean;
  /** 生效下载限速 */
  downloadLimit: number;
  /** 生效上传限速 */
  uploadLimit: number;
}

/**
 * 解析 HH:mm 时间为当天分钟数
 * @param value 时间文本
 * @returns 分钟数，非法时返回 null
 */
export const parseClockMinutes = (value: string): number | null => {
  const matched = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(value.trim());
  if (!matched) {
    return null;
  }
  return Number(matched[1]) * 60 + Number(matched[2]);
};

/**
 * 判断当前分钟是否处于时间段内
 * 支持跨午夜时间段，如 23:00 - 07:00
 * @param currentMinutes 当前分钟
 * @param startMinutes 开始分钟
 * @param endMinutes 结束分钟
 * @returns 是否处于时间段内
 */
export const isWithinTimeWindow = (
  currentMinutes: number,
  startMinutes: number,
  endMinutes: number,
): boolean => {
  if (startMinutes === endMinutes) {
    return true;
  }
  if (startMinutes < endMinutes) {
    return currentMinutes >= startMinutes && currentMinutes < endMinutes;
  }
  return currentMinutes >= startMinutes || currentMinutes < endMinutes;
};

/**
 * 计算限速计划状态
 * @param config 计划配置
 * @param now 当前时间
 * @returns 计划状态
 */
export const getSpeedScheduleState = (
  config: SpeedScheduleConfig,
  now = new Date(),
): SpeedScheduleState => {
  const startMinutes = parseClockMinutes(config.start);
  const endMinutes = parseClockMinutes(config.end);
  const valid =
    config.enable && startMinutes !== null && endMinutes !== null;
  const currentMinutes = now.getHours() * 60 + now.getMinutes();
  const active =
    valid &&
    isWithinTimeWindow(
      currentMinutes,
      startMinutes as number,
      endMinutes as number,
    );
  return {
    enabled: valid,
    active,
    downloadLimit: Math.max(0, Math.floor(config.downloadLimit)),
    uploadLimit: Math.max(0, Math.floor(config.uploadLimit)),
  };
};
