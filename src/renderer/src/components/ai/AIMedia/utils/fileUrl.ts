export const filePathToFileUrl = (filePath: unknown): string => {
  if (typeof filePath !== 'string') return '';
  const trimmed = filePath.trim();
  if (!trimmed) return '';

  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  if (/^file:\/\//i.test(trimmed)) return trimmed;
  const normalized = trimmed.replace(/\\/g, '/');
  const withLeadingSlash = normalized.startsWith('/')
    ? normalized
    : `/${normalized}`;
  return `file://${encodeURI(withLeadingSlash)}`;
};
