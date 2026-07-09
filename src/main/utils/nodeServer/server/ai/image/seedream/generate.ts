import { LogicFuncProps } from '../../../../router';
import { seedreamImageAgent } from '../../../../../ai/aiImage/index';
import { SeedreamGenerateOptions } from '../../../../../ai/aiImage/seedreamImage';
import path from 'node:path';
import { readFileBase64 } from '../../../../../node/utils';

export type SeedreamGenerateRequest = SeedreamGenerateOptions & {
  imagePaths?: string[];
};

export type SeedreamGenerateResponse = unknown;

type SeedreamGenerateProps = LogicFuncProps<
  SeedreamGenerateResponse,
  SeedreamGenerateRequest
>;

// info generateImage
export default async function (requestData: SeedreamGenerateProps) {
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

  return await seedreamImageAgent.generateImage({ ...rest, images });
}
