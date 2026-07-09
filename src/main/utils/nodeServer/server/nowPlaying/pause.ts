import { pausePlayback } from '../../../native/nowPlaying';

export type NowPlayingControlResponse = {
  success: boolean;
  message?: string;
};

/**
 * 暂停当前媒体播放
 * 返回操作是否成功及提示信息
 */
export default async function (): Promise<NowPlayingControlResponse> {
  try {
    await pausePlayback();
    return {
      success: true,
      message: '已暂停播放',
    };
  } catch (error) {
    return {
      success: false,
      message: `暂停播放失败: ${error instanceof Error ? error.message : String(error)}`,
    };
  }
}
