import { LogicFuncProps } from '../../../../router';
import { klingVideoAgent } from '../../../../../ai/aiVideo/index';
import { KlingGenerateOptions } from '../../../../../ai/aiVideo/klingVideo';
import path from 'node:path';
import { readFileBase64 } from '../../../../../node/utils';

export type KlingImage2VideoRequest = KlingGenerateOptions & {
  imagePaths?: string[];
};

export type KlingImage2VideoResponse = unknown;

type KlingImage2VideoProps = LogicFuncProps<
  KlingImage2VideoResponse,
  KlingImage2VideoRequest
>;

// info image2video
export default async function (requestData: KlingImage2VideoProps) {
  const {
    requestBody: { body },
  } = requestData;

  const { imagePaths, ...rest } = body;

  const toMimeType = (filePath: string) => {
    const ext = path.extname(filePath).toLowerCase();
    if (ext === '.jpg' || ext === '.jpeg') return 'image/jpeg';
    if (ext === '.png') return 'image/png';
    if (ext === '.webp') return 'image/webp';
    if (ext === '.gif') return 'image/gif';
    return 'image/png';
  };

  if (rest.image_url || !Array.isArray(imagePaths) || imagePaths.length === 0) {
    return await klingVideoAgent.image2video(rest);
  }

  const firstPath = imagePaths[0];
  const base64 = await readFileBase64(firstPath);
  const mapped: KlingGenerateOptions = {
    ...rest,
    image_url: `data:${toMimeType(firstPath)};base64,${base64}`,
  };
  return await klingVideoAgent.image2video(mapped);
}
