import { hideRecorderFullScreenWin } from '../../../routerWin/recorderFullScreen/win';

export type RecorderFullHideResponse = {
  success: boolean;
  message?: string;
};

export default async function () {
  try {
    hideRecorderFullScreenWin();
    return {
      success: true,
      message: '全屏录制窗口已隐藏',
    };
  } catch (error) {
    return {
      success: false,
      message: `隐藏全屏录制窗口失败: ${error}`,
    };
  }
}
