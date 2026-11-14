/**
 * 解析 ISO8601 时长
 * @param value 时长文本
 * @returns 毫秒
 */
export const parseIsoDurationMs = (value: string): number => {
  const match =
    /^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+(?:\.\d+)?)S)?)?$/i.exec(
      value.trim(),
    );
  if (!match) {
    return 0;
  }
  const days = Number(match[1] ?? 0);
  const hours = Number(match[2] ?? 0);
  const minutes = Number(match[3] ?? 0);
  const seconds = Number(match[4] ?? 0);
  return Math.round(
    ((days * 24 + hours) * 60 * 60 + minutes * 60 + seconds) * 1000,
  );
};
