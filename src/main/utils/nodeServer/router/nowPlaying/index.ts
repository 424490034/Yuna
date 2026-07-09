import { NodeIPCServerUrl } from '../../consts/router';
import {
  nowPlayingGet,
  nowPlayingPause,
  nowPlayingResume,
  nowPlayingToggle,
  nowPlayingNext,
  nowPlayingPrevious,
} from '../../server/nowPlaying';

export const nowPlayingRouter = {
  [NodeIPCServerUrl.NowPlayingGet]: nowPlayingGet,
  [NodeIPCServerUrl.NowPlayingPause]: nowPlayingPause,
  [NodeIPCServerUrl.NowPlayingResume]: nowPlayingResume,
  [NodeIPCServerUrl.NowPlayingToggle]: nowPlayingToggle,
  [NodeIPCServerUrl.NowPlayingNext]: nowPlayingNext,
  [NodeIPCServerUrl.NowPlayingPrevious]: nowPlayingPrevious,
};