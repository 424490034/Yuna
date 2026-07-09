import { togglePlayback } from '../../../native/nowPlaying';

export type NowPlayingControlResponse = {
  success: boolean;
  message?: string;
};

/**
 * 切换播放/暂停状态
 * 返回操作是否成功及提示信息
 */
export default async function (): Promise<NowPlayingControlResponse> {
  try {
    await togglePlayback();
    return {
      success: true,
      message: '已切换播放/暂停状态',
    };
  } catch (error) {
    return {
      success: false,
      message: `切换播放/暂停失败: ${error instanceof Error ? error.message : String(error)}`,
    };
  }
}
