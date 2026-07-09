import { LogicFuncProps } from '../../router';
import { controlDLNAPlayback, ControlOptions } from '../../../dlna';

export type DLNAControlPlaybackRequest = ControlOptions;
export type DLNAControlPlaybackResponse = { success: boolean; message: string };

type DLNAControlPlaybackProps = LogicFuncProps<
  DLNAControlPlaybackRequest,
  DLNAControlPlaybackResponse
>;

/**
 * 控制 DLNA 设备播放（播放/暂停/停止/快进/快退）
 */
export default async function ({
  requestBody: { body },
}: DLNAControlPlaybackProps): Promise<DLNAControlPlaybackResponse> {
  const result = await controlDLNAPlayback(body);
  return result;
}