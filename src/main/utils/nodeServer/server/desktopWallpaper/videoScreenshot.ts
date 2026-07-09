import {
  videoGetCover,
  VideoGetCoverReturn,
} from '../../../node/fluentFfmpegFormat';
import { LogicFuncProps } from '../../router';

export type VideoScreenshotRequest = {
  videoPath: string;
};

export type VideoScreenshotResponse = VideoGetCoverReturn;

type VideoScreenshotProps = LogicFuncProps<
  VideoScreenshotResponse,
  VideoScreenshotRequest
>;

export default async function (requestData: VideoScreenshotProps) {
  const {
    requestBody: { body },
  } = requestData;

  const { videoPath } = body;

  const screenshot = await videoGetCover(videoPath);

  return screenshot;
}
