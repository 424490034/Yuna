import {
  videoGetCover,
  VideoGetCoverReturn,
} from '../../../node/fluentFfmpegFormat';
import { LogicFuncProps } from '../../router';

export type VideoBatchScreenshotRequest = {
  videoPaths: string[];
};

export type VideoBatchScreenshotResponse = (VideoGetCoverReturn & {
  videoPath: string;
})[];

type VideoBatchScreenshotProps = LogicFuncProps<
  VideoBatchScreenshotResponse,
  VideoBatchScreenshotRequest
>;

export default async function (requestData: VideoBatchScreenshotProps) {
  const {
    requestBody: { body },
  } = requestData;

  const { videoPaths } = body;

  const result = await Promise.all(
    videoPaths.map(async (videoPath: string) => {
      const screenshot = await videoGetCover(videoPath);

      return {
        ...screenshot,
        videoPath,
      };
    }),
  );

  return result;
}
