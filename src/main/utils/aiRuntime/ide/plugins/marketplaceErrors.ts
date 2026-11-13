/**
 * marketplaceErrors — 市场/git 错误信息提取（纯逻辑，便于单测）。
 */

/** 转错误消息（Error 优先取 message） */
export function toErrorMessage(error: unknown, fallback = 'Unknown error'): string {
  if (error instanceof Error && error.message.trim()) {
    return error.message;
  }
  return String(error ?? fallback);
}

/** 从 git/simple-git 错误中提取可读信息（stderr 优先） */
export function formatGitError(error: unknown, fallback: string): string {
  const stderr =
    error && typeof error === 'object' && 'stderr' in error && typeof (error as { stderr?: unknown }).stderr === 'string'
      ? String((error as { stderr?: string }).stderr).trim()
      : '';
  if (stderr) {
    return stderr;
  }
  return toErrorMessage(error, fallback);
}
