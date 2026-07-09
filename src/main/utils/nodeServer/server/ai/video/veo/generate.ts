import { LogicFuncProps } from '../../../../router';
import { veoVideoAgent } from '../../../../../ai/aiVideo/index';
import { VeoGenerateOptions } from '../../../../../ai/aiVideo/veoVideo';
import path from 'node:path';
import { readFileBase64 } from '../../../../../node/utils';

export type VeoGenerateRequest = VeoGenerateOptions & {
  imagePaths?: string[];
};

export type VeoGenerateResponse = unknown;

type VeoGenerateProps = LogicFuncProps<VeoGenerateResponse, VeoGenerateRequest>;

// info generateVideo
export default async function (requestData: VeoGenerateProps) {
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

  if (rest.input_reference || !Array.isArray(imagePaths) || imagePaths.length === 0) {
    return await veoVideoAgent.generateVideo(rest);
  }

  const refs = (
    await Promise.all(
      imagePaths.map(async (p) => {
        const base64 = await readFileBase64(p);
        return `data:${toMimeType(p)};base64,${base64}`;
      }),
    )
  ).filter((s) => typeof s === 'string' && s.length > 0);

  const mapped: VeoGenerateOptions = {
    ...rest,
    input_reference: refs.length > 1 ? refs : refs[0],
  };

  return await veoVideoAgent.generateVideo(mapped);
}
