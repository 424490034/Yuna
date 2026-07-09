/**
 * Diff 视图组件
 * 展示文件变更的行级对比（旧内容 → 新内容）
 * 使用 diff 包进行行级 diff 计算
 */
import { useMemo } from 'react';
import { diffLines } from 'diff';
import type { GeneratedFileBaseline } from '../../lib/generated-files';
import styled from 'styled-components';

/* Diff 行类型 */
type DiffLineType = 'added' | 'removed' | 'unchanged';

/* 单行 diff 信息 */
interface DiffLine {
  type: DiffLineType;
  content: string;
}

/* Diff 计算结果 */
type DiffResult =
  | { status: 'ready'; lines: DiffLine[] }
  | { status: 'unavailable'; reason: string };

/* DiffView 组件属性 */
interface DiffViewProps {
  fullContent?: string;
  edits?: Array<{ old: string; new: string }>;
  baseline?: GeneratedFileBaseline;
  action?: 'created' | 'modified';
}

/* 行末标准化 */
function normaliseEol(text: string): string {
  return text.replace(/\r\n/g, '\n');
}

/* 从 fullContent + baseline 计算 diff 行 */
function computeFullContentDiff(
  fullContent: string,
  baseline: GeneratedFileBaseline | undefined,
  action: 'created' | 'modified',
): DiffResult {
  const normalized = normaliseEol(fullContent);
  const lines: DiffLine[] = [];

  if (action === 'created' || baseline?.status === 'missing') {
    for (const line of normalized.split('\n')) {
      lines.push({ type: 'added', content: line });
    }
    return { status: 'ready', lines };
  }

  if (baseline?.status === 'unavailable') {
    return {
      status: 'unavailable',
      reason: baseline.reason || '无法获取文件基线内容',
    };
  }

  if (baseline?.status !== 'ok') {
    return {
      status: 'unavailable',
      reason: '缺少文件基线内容，无法生成精确变更对比',
    };
  }

  const oldText = normaliseEol(baseline.content);
  const pieces = diffLines(oldText, normalized);
  for (const piece of pieces) {
    const pieceLines = piece.value.split('\n');
    if (piece.value.endsWith('\n')) pieceLines.pop();
    const type: DiffLineType = piece.added
      ? 'added'
      : piece.removed
        ? 'removed'
        : 'unchanged';
    for (const line of pieceLines) {
      lines.push({ type, content: line });
    }
  }
  return { status: 'ready', lines };
}

/* 从 edits 计算 diff 行 */
function computeEditsDiff(
  edits: Array<{ old: string; new: string }>,
): DiffLine[] {
  const lines: DiffLine[] = [];
  for (let i = 0; i < edits.length; i++) {
    const edit = edits[i];
    if (i > 0) lines.push({ type: 'unchanged', content: '' });
    const oldLines = normaliseEol(edit.old).split('\n');
    const newLines = normaliseEol(edit.new).split('\n');
    for (const line of oldLines) {
      if (line) lines.push({ type: 'removed', content: line });
    }
    for (const line of newLines) {
      if (line) lines.push({ type: 'added', content: line });
    }
  }
  return lines;
}

/* Diff 容器 */
const DiffContainer = styled.div`
  font-family: 'Consolas', 'Monaco', 'Courier New', monospace;
  font-size: 0.75rem;
  line-height: 1.6;
  border-radius: 0.375rem;
  overflow: hidden;
  border: 1px solid hsl(var(--border) / 0.3);
`;

/* 单行 diff */
const DiffLineRow = styled.div<{ $type: DiffLineType }>`
  display: flex;
  min-height: 1.4em;
  padding: 0 0.5rem;
  background: ${({ $type }) =>
    $type === 'added'
      ? 'hsl(var(--primary) / 0.1)'
      : $type === 'removed'
        ? 'hsl(var(--destructive) / 0.1)'
        : 'transparent'};
  border-left: 3px solid
    ${({ $type }) =>
      $type === 'added'
        ? 'hsl(var(--primary) / 0.5)'
        : $type === 'removed'
          ? 'hsl(var(--destructive) / 0.5)'
          : 'transparent'};
`;

/* 行号 */
const LineNum = styled.span<{ $type: DiffLineType }>`
  display: inline-block;
  min-width: 2.5rem;
  padding-right: 0.5rem;
  text-align: right;
  color: ${({ $type }) =>
    $type === 'added'
      ? 'hsl(var(--primary))'
      : $type === 'removed'
        ? 'hsl(var(--destructive))'
        : 'hsl(var(--muted-foreground))'};
  user-select: none;
  opacity: 0.7;
`;

/* 行内容 */
const LineContent = styled.span<{ $type: DiffLineType }>`
  flex: 1;
  white-space: pre-wrap;
  word-break: break-all;
  color: ${({ $type }) =>
    $type === 'added'
      ? 'hsl(var(--primary))'
      : $type === 'removed'
        ? 'hsl(var(--destructive))'
        : 'hsl(var(--foreground))'};
`;

/* 统计栏 */
const StatsBar = styled.div`
  display: flex;
  align-items: center;
  gap: 0.75rem;
  padding: 0.5rem 0.75rem;
  background: hsl(var(--muted) / 0.2);
  border-bottom: 1px solid hsl(var(--border) / 0.3);
  font-size: 0.75rem;
  color: hsl(var(--muted-foreground));
`;

/* 统计数字 */
const StatAdded = styled.span`
  color: hsl(var(--primary));
  font-weight: 500;
`;
const StatRemoved = styled.span`
  color: hsl(var(--destructive));
  font-weight: 500;
`;

/* Diff 视图组件 */
export function DiffView({
  fullContent,
  edits,
  baseline,
  action,
}: DiffViewProps) {
  /* 计算 diff 行列表 */
  const diffResult = useMemo(() => {
    if (fullContent != null)
      return computeFullContentDiff(fullContent, baseline, action || 'modified');
    if (edits?.length)
      return { status: 'ready' as const, lines: computeEditsDiff(edits) };
    return { status: 'ready' as const, lines: [] };
  }, [fullContent, edits, baseline, action]);

  /* Diff 行列表 */
  const diffLines = useMemo(
    () => (diffResult.status === 'ready' ? diffResult.lines : []),
    [diffResult],
  );

  /* 统计 */
  const stats = useMemo(() => {
    let added = 0;
    let removed = 0;
    for (const line of diffLines) {
      if (line.type === 'added') added++;
      if (line.type === 'removed') removed++;
    }
    return { added, removed };
  }, [diffLines]);

  if (diffResult.status === 'unavailable') {
    return (
      <DiffContainer>
        <StatsBar aria-live="polite">{diffResult.reason}</StatsBar>
      </DiffContainer>
    );
  }

  if (diffLines.length === 0) {
    return (
      <DiffContainer>
        <StatsBar aria-live="polite">无变更内容</StatsBar>
      </DiffContainer>
    );
  }

  return (
    <DiffContainer>
      <StatsBar aria-live="polite">
        <span>变更统计:</span>
        <StatAdded>+{stats.added} 行</StatAdded>
        <StatRemoved>-{stats.removed} 行</StatRemoved>
      </StatsBar>
      {diffLines.map((line, idx) => (
        <DiffLineRow
          key={idx}
          $type={line.type}
          aria-label={`${line.type === 'added' ? '新增行' : line.type === 'removed' ? '删除行' : '未变更行'}：${line.content}`}
        >
          <LineNum $type={line.type}>
            {line.type === 'added' ? '+' : line.type === 'removed' ? '-' : ' '}
          </LineNum>
          <LineContent $type={line.type}>{line.content}</LineContent>
        </DiffLineRow>
      ))}
    </DiffContainer>
  );
}
