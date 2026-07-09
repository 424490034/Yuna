import { showRecorderFullScreenWin } from '../../../routerWin/recorderFullScreen/win';

export type RecorderFullShowResponse = {
  success: boolean;
  message?: string;
};

export default async function () {
  try {
    showRecorderFullScreenWin();
    return {
      success: true,
      message: '全屏录制窗口已显示',
    };
  } catch (error) {
    return {
      success: false,
      message: `显示全屏录制窗口失败: ${error}`,
    };
  }
}
