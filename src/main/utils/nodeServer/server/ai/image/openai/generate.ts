import { LogicFuncProps } from '../../../../router';
import { aiImageAgent } from '../../../../../ai/aiImage/index';
import { GenerateImageOptions } from '../../../../../ai/aiImage/gptImage';
import path from 'node:path';
import { readFileBase64 } from '../../../../../node/utils';

export type OpenAIImageGenerateRequest = {
  prompt: string;
  options?: GenerateImageOptions;
  imagePaths?: string[];
};

export type OpenAIImageGenerateResponse = string[];

type OpenAIImageGenerateProps = LogicFuncProps<
  OpenAIImageGenerateResponse,
  OpenAIImageGenerateRequest
>;

// info generateImage
export default async function (requestData: OpenAIImageGenerateProps) {
  const {
    requestBody: {
      body: { prompt, options, imagePaths },
    },
  } = requestData;

  const toMimeType = (filePath: string) => {
    const ext = path.extname(filePath).toLowerCase();
    if (ext === '.jpg' || ext === '.jpeg') return 'image/jpeg';
    if (ext === '.png') return 'image/png';
    if (ext === '.webp') return 'image/webp';
    if (ext === '.gif') return 'image/gif';
    return 'image/png';
  };

  const images = Array.isArray(imagePaths)
    ? (
        await Promise.all(
          imagePaths.map(async (p) => {
            const base64 = await readFileBase64(p);
            return `data:${toMimeType(p)};base64,${base64}`;
          }),
        )
      ).filter((s) => typeof s === 'string' && s.length > 0)
    : undefined;

  return await aiImageAgent.generateImage(prompt, options, images);
}
