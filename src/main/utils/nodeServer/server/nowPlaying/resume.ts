import { resumePlayback } from '../../../native/nowPlaying';

export type NowPlayingControlResponse = {
  success: boolean;
  message?: string;
};

/**
 * 继续当前媒体播放
 * 返回操作是否成功及提示信息
 */
export default async function (): Promise<NowPlayingControlResponse> {
  try {
    await resumePlayback();
    return {
      success: true,
      message: '已继续播放',
    };
  } catch (error) {
    return {
      success: false,
      message: `继续播放失败: ${error instanceof Error ? error.message : String(error)}`,
    };
  }
}
