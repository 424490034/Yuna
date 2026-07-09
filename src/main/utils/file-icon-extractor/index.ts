import { extractIconsPng } from '../native/icon';

export default async function (
  filePath: string,
  destinationPath: string,
  callback?: (error?: Error | null) => void,
  format = 'png',
  outputBaseName?: string,
  iconIndex?: number,
  size: number = 256,
) {
  const ok = extractIconsPng(filePath, destinationPath, {
    format,
    outputBaseName,
    iconIndex: iconIndex ?? 0,
    size,
  });
  if (ok) {
    callback?.(null);
  } else {
    callback?.(new Error('native icon extractor is unavailable'));
  }
}
