import { nextTrack } from '../../../native/nowPlaying';

export type NowPlayingControlResponse = {
  success: boolean;
  message?: string;
};

/**
 * 切换到下一曲
 * 返回操作是否成功及提示信息
 */
export default async function (): Promise<NowPlayingControlResponse> {
  try {
    await nextTrack();
    return {
      success: true,
      message: '已切到下一曲',
    };
  } catch (error) {
    return {
      success: false,
      message: `切到下一曲失败: ${error instanceof Error ? error.message : String(error)}`,
    };
  }
}
