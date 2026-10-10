/**
 * lspDiagnosticsNoticeCore — LSP 语义诊断回注纯核心（洋葱圈 Core 层）
 * ：write/edit 落盘并同步 LSP 后拉取诊断，将 error/warning 级问题
 * 以与语法守卫同款的提示性警告段附于工具成功返回文本，
 * 交由主模型下一步自修复（不硬失败；语法守卫的语义层增强）。
 */

/** LSP 诊断形状（与 LspService.LspDiagnostic 子集兼容） */
export interface LspNoticeDiagnostic {
  line: number;
  character: number;
  message: string;
  severity: 'error' | 'warning' | 'information';
  code?: number;
}

/** 单次报告的诊断上限（超出丢弃，避免长输出刷屏） */
export const MAX_LSP_DIAGNOSTICS_NOTICE = 5;

/**
 * 构建附加到成功返回文本的 LSP 诊断警告段：
 * 仅收 error/warning 级（information 噪声不回注），无命中返回 null
 */
export function formatLspDiagnosticsNotice(
  relPath: string,
  diagnostics: LspNoticeDiagnostic[],
): string | null {
  const actionable = diagnostics.filter(
    (d) => d.severity === 'error' || d.severity === 'warning',
  );
  if (actionable.length === 0) {
    return null;
  }
  const lines = actionable.slice(0, MAX_LSP_DIAGNOSTICS_NOTICE).map((d) => {
    const code = d.code !== undefined ? ` TS${d.code}` : '';
    return `- ${relPath}:${d.line}:${d.character} - ${d.severity}${code}: ${d.message}`;
  });
  const omitted = actionable.length - lines.length;
  return [
    `[lsp diagnostics detected after edit in ${relPath} — please self-fix in the next step]`,
    ...lines,
    ...(omitted > 0 ? [`- …and ${omitted} more diagnostic(s) omitted`] : []),
  ].join('\n');
}
