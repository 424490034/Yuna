import { AIControlModel } from '../../nodeServer/store/ai/control';
import { aiLogger } from '../../logger';

type UnknownRecord = Record<string, unknown>;

const isRecord = (value: unknown): value is UnknownRecord =>
  typeof value === 'object' && value !== null;

const pickString = (value: unknown): string | undefined =>
  typeof value === 'string' ? value : undefined;

const parseJsonMaybe = (value: string): unknown | undefined => {
  try {
    return JSON.parse(value) as unknown;
  } catch {
    return undefined;
  }
};

const extractSeedanceError = (
  errorText: string,
): { errorCode?: string; message?: string } => {
  const parsed = parseJsonMaybe(errorText);
  if (!isRecord(parsed)) return {};

  const candidates: string[] = [];
  const topMessage = pickString(parsed.message);
  if (topMessage) candidates.push(topMessage);

  const dataRecord = isRecord(parsed.data) ? parsed.data : undefined;
  const dataMessage = dataRecord ? pickString(dataRecord.message) : undefined;
  if (dataMessage) candidates.push(dataMessage);

  const dataDataRecord =
    dataRecord && isRecord(dataRecord.data) ? dataRecord.data : undefined;
  const nestedErrorRecord =
    dataDataRecord && isRecord(dataDataRecord.error)
      ? dataDataRecord.error
      : undefined;
  const nestedErrorMessage = nestedErrorRecord
    ? pickString(nestedErrorRecord.message)
    : undefined;
  if (nestedErrorMessage) candidates.push(nestedErrorMessage);

  for (const c of candidates) {
    const maybeObj = parseJsonMaybe(c);
    if (!isRecord(maybeObj)) continue;
    const errorRecord = isRecord(maybeObj.error) ? maybeObj.error : undefined;
    if (!errorRecord) continue;
    const errorCode = pickString(errorRecord.code);
    const message = pickString(errorRecord.message);
    return { errorCode, message };
  }

  return {};
};

const createSeedanceError = (props: {
  message: string;
  statusCode: number;
  errorCode?: string;
}) => {
  const err = new Error(props.message) as Error & {
    statusCode?: number;
    errorCode?: string;
  };
  err.statusCode = props.statusCode;
  if (props.errorCode) err.errorCode = props.errorCode;
  return err;
};

export interface SeedanceGenerateOptions {
  model: string;
  prompt: string;
  seconds: number;
  input_reference?: string;
  size?: string;
  first_frame_image?: string;
  last_frame_image?: string;
}

export class SeedanceVideoAgent {
  private static instance: SeedanceVideoAgent;

  private constructor() {}

  public static getInstance(): SeedanceVideoAgent {
    if (!SeedanceVideoAgent.instance) {
      SeedanceVideoAgent.instance = new SeedanceVideoAgent();
    }
    return SeedanceVideoAgent.instance;
  }

  private getConfig() {
    const config = AIControlModel.query();
    const baseUrl = config.aiUrl.replace(/\/+$/, '');
    return {
      baseUrl,
      apiKey: config.apiKey,
    };
  }

  private async request(path: string, options: RequestInit = {}) {
    const { baseUrl, apiKey } = this.getConfig();
    const url = `${baseUrl}${path}`;

    const headers = {
      Authorization: `Bearer ${apiKey}`,
      ...options.headers,
    };

    aiLogger.info(`[SeedanceVideoAgent] Request: ${url}`);

    try {
      const response = await fetch(url, {
        ...options,
        headers,
      });

      if (!response.ok) {
        const errorText = await response.text();
        const extracted = extractSeedanceError(errorText);
        if (extracted.errorCode === 'InputTextSensitiveContentDetected') {
          throw createSeedanceError({
            message: '输入文本可能包含敏感信息，请修改后重试',
            statusCode: response.status,
            errorCode: extracted.errorCode,
          });
        }

        const snippet =
          errorText.length > 800 ? `${errorText.slice(0, 800)}...` : errorText;
        throw createSeedanceError({
          message: `Seedance API Error: ${response.status} ${response.statusText} - ${snippet}`,
          statusCode: response.status,
          errorCode: extracted.errorCode,
        });
      }

      const data = await response.json();
      return data;
    } catch (error) {
      aiLogger.error('[SeedanceVideoAgent] Error:', error);
      throw error;
    }
  }

  /**
   * 生成视频
   * POST /v1/videos
   */
  public async generateVideo(options: SeedanceGenerateOptions) {
    const formData = new FormData();
    formData.append('model', options.model);
    formData.append('prompt', options.prompt);
    formData.append('seconds', String(options.seconds));
    if (options.input_reference)
      formData.append('input_reference', options.input_reference);
    if (options.size) formData.append('size', options.size);
    if (options.first_frame_image)
      formData.append('first_frame_image', options.first_frame_image);
    if (options.last_frame_image)
      formData.append('last_frame_image', options.last_frame_image);

    return this.request('/v1/videos', {
      method: 'POST',
      body: formData,
    });
  }

  /**
   * 查询任务
   * GET /v1/videos/{id}
   */
  public async getTask(taskId: string) {
    return this.request(`/v1/videos/${taskId}`, {
      method: 'GET',
    });
  }
}
