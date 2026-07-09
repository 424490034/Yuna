import { FluxGenerateOptions, fluxImageAgent } from '../../../../../ai/aiImage';
import { LogicFuncProps } from '../../../../router';
import { readFileBase64 } from '../../../../../node/utils';

export type FluxGenerateRequest = FluxGenerateOptions & {
  imagePaths?: string[];
};

export type FluxGenerateResponse = unknown;

type FluxGenerateProps = LogicFuncProps<
  FluxGenerateResponse,
  FluxGenerateRequest
>;

// info generateImage
export default async function (requestData: FluxGenerateProps) {
  const {
    requestBody: { body },
  } = requestData;

  const { imagePaths, ...rest } = body;
  if (!Array.isArray(imagePaths) || imagePaths.length === 0) {
    return await fluxImageAgent.generateImage(rest);
  }

  const base64List = (
    await Promise.all(imagePaths.slice(0, 8).map((p) => readFileBase64(p)))
  ).filter((s) => typeof s === 'string' && s.length > 0);

  const mapped: FluxGenerateOptions = { ...rest };
  base64List.forEach((b64, index) => {
    const key =
      index === 0 ? 'input_image' : (`input_image_${index + 1}` as const);
    (mapped as FluxGenerateOptions & Record<string, string>)[key] = b64;
  });

  return await fluxImageAgent.generateImage(mapped);
}
