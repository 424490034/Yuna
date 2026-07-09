import { LogicFuncProps } from '../../router';
import { getNowPlaying, NowPlayingInfo } from '../../../native/nowPlaying';

export type NowPlayingGetResponse = NowPlayingInfo;

type NowPlayingGetProps = LogicFuncProps<void, NowPlayingGetResponse>;

/**
 * 获取当前系统媒体的 Now Playing 信息
 * 返回当前播放的标题、艺术家、专辑以及播放状态
 */
export default async function (
  _props: NowPlayingGetProps,
): Promise<NowPlayingGetResponse> {
  const info = await getNowPlaying();
  return info;
}
