import { previousTrack } from '../../../native/nowPlaying';

export type NowPlayingControlResponse = {
  success: boolean;
  message?: string;
};

/**
 * 切换到上一曲
 * 返回操作是否成功及提示信息
 */
export default async function (): Promise<NowPlayingControlResponse> {
  try {
    await previousTrack();
    return {
      success: true,
      message: '已切到上一曲',
    };
  } catch (error) {
    return {
      success: false,
      message: `切到上一曲失败: ${error instanceof Error ? error.message : String(error)}`,
    };
  }
}
