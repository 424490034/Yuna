import { openRecorderFullScreenWin } from '../../../routerWin/recorderFullScreen/win';

export type RecorderFullOpenResponse = {
  success: boolean;
  message?: string;
};

export default async function () {
  try {
    openRecorderFullScreenWin();
    return {
      success: true,
      message: '全屏录制窗口已打开',
    };
  } catch (error) {
    return {
      success: false,
      message: `打开全屏录制窗口失败: ${error}`,
    };
  }
}
