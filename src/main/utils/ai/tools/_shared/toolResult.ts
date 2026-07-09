import { truncateText } from './truncateText';

export type ToolOkResult<TDetails> = {
  status: 'ok';
  summary?: string;
  text: string;
  truncated: boolean;
  originalLength: number;
  details: TDetails;
};

export type ToolErrorResult<TDetails = unknown> = {
  status: 'error';
  message: string;
  text: string;
  details?: TDetails;
};

export function toolOk<TDetails>(params: {
  details: TDetails;
  summary?: string;
  maxTextChars?: number;
}): ToolOkResult<TDetails> {
  const textRaw = JSON.stringify(params.details, null, 2);
  const truncated = truncateText({
    text: textRaw,
    maxChars: params.maxTextChars ?? 200_000,
  });

  return {
    status: 'ok',
    summary: params.summary,
    text: truncated.text,
    truncated: truncated.truncated,
    originalLength: truncated.originalLength,
    details: params.details,
  };
}

export function toolError<TDetails = unknown>(params: {
  message: string;
  details?: TDetails;
}): ToolErrorResult<TDetails> {
  const detailsText =
    typeof params.details === 'undefined'
      ? ''
      : `\n\nDetails:\n${JSON.stringify(params.details, null, 2)}`;

  return {
    status: 'error',
    message: params.message,
    text: `${params.message}${detailsText}`,
    details: params.details,
  };
}

