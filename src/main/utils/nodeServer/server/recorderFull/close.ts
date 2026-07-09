import { closeRecorderFullScreenWin } from '../../../routerWin/recorderFullScreen/win';

export type RecorderFullCloseResponse = {
  success: boolean;
  message?: string;
};

export default async function () {
  try {
    closeRecorderFullScreenWin();
    return {
      success: true,
      message: '全屏录制窗口已关闭',
    };
  } catch (error) {
    return {
      success: false,
      message: `关闭全屏录制窗口失败: ${error}`,
    };
  }
}
