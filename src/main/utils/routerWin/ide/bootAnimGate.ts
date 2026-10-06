// info 开机动画播放闸门：本次应用运行仅放行一次
// info 首个被创建的 IDE 窗口（宿主/agent/editor/全能终端/内置浏览器）领取放行资格，
// info 领取结果通过 URL 参数 bootAnim=1 传给渲染层；其后新开的任何窗口都不再播放

/** 开机动画放行参数名（渲染层 ideEntry 读取此参数决定是否挂载动画） */
export const BOOT_ANIM_URL_PARAM = 'bootAnim';

/** 本次应用运行是否已被某个窗口领取放行资格 */
let claimed = false;

/**
 * 领取开机动画播放资格：本次应用运行仅首个调用者返回 true
 * @returns true 表示该窗口应播放开机动画
 */
export const claimBootAnimPlayback = (): boolean => {
  if (claimed) {
    return false;
  }
  claimed = true;
  return true;
};

/** 仅测试使用：重置闸门状态 */
export const resetBootAnimGate = (): void => {
  claimed = false;
};