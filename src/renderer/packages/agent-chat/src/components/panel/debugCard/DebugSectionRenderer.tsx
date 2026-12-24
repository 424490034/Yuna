// info debug 卡分组渲染器：按 action 语义分组选择展示形态（键值/表格/树形/等宽块）
// info 数据面为 DebugViewBlock.payload 已知键；无结构时统一走 fallbackText 等宽兜底

import { useMemo, useState } from 'react';
import type { DebugViewBlock } from './types';
import {
  Body,
  DataTable,
  DataTableHead,
  DataTableRow,
  ExpandToggle,
  FixedCell,
  FlexCell,
  KeyValueKey,
  KeyValueRow,
  KeyValueValue,
  MonoPre,
  SectionTitle,
  TreeRow,
} from './debugCard.styles';
import { useI18n } from '../../../i18n';

/** 长文本收起预览字符预算（同既有工具卡 RESULT_PREVIEW 模式） */
const PREVIEW_CHARS = 2000;

/** 宽松取 payload 已知键（类型收敛：unknown → 未知数组/对象/标量三态） */
function payloadKey(block: DebugViewBlock, key: string): unknown {
  const value = block.payload?.[key];
  return value === undefined ? null : value;
}

/** 判定是否为数组（渲染表格/树形用） */
function asArray(value: unknown): Record<string, unknown>[] {
  return Array.isArray(value) ? (value.filter((item) => typeof item === 'object' && item !== null) as Record<string, unknown>[]) : [];
}

/** 判定是否为对象（session 快照用） */
function asObject(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

/** 标量安全字符串化（对象 JSON 串化，其他 String()） */
function scalar(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'object') return JSON.stringify(value);
  return String(value);
}

/** 会话组：snapshot/sessions 键值行 */
function SessionSection({ block }: { block: DebugViewBlock }) {
  const { t } = useI18n();
  const snapshot = asObject(payloadKey(block, 'snapshot'));
  const sessions = asArray(payloadKey(block, 'sessions'));
  const rows: Array<{ label: string; value: string }> = [];
  if (snapshot) {
    for (const key of ['state', 'adapter', 'program', 'pid', 'timedOut']) {
      if (snapshot[key] !== undefined) rows.push({ label: key, value: scalar(snapshot[key]) });
    }
  }
  for (const [index, session] of sessions.entries()) {
    rows.push({ label: `#${index + 1}`, value: scalar(session.id ?? session.adapter ?? session) });
  }
  if (rows.length === 0) return null;
  return (
    <>
      <SectionTitle>{t('agent.debug.session')}</SectionTitle>
      {rows.map((row) => (
        <KeyValueRow key={`dbg-s-${row.label}-${row.value}`}>
          <KeyValueKey>{row.label}</KeyValueKey>
          <KeyValueValue>{row.value}</KeyValueValue>
        </KeyValueRow>
      ))}
    </>
  );
}

/** 流控组：state/线程位置键值行 */
function FlowSection({ block }: { block: DebugViewBlock }) {
  const { t } = useI18n();
  const state = scalar(payloadKey(block, 'state'));
  const threads = asArray(payloadKey(block, 'threads'));
  if (state === '' && threads.length === 0) return null;
  return (
    <>
      <SectionTitle>{t('agent.debug.flow')}</SectionTitle>
      {state !== '' ? (
        <KeyValueRow>
          <KeyValueKey>state</KeyValueKey>
          <KeyValueValue>{state}</KeyValueValue>
        </KeyValueRow>
      ) : null}
      {threads.map((thread) => (
        <KeyValueRow key={`dbg-f-${scalar(thread.id)}`}>
          <KeyValueKey>{`#${scalar(thread.id)}`}</KeyValueKey>
          <KeyValueValue>{scalar(thread.name)}</KeyValueValue>
        </KeyValueRow>
      ))}
    </>
  );
}

/** 断点组：行表（file/line/condition/verified） */
function BreakpointSection({ block }: { block: DebugViewBlock }) {
  const { t } = useI18n();
  const rows = [
    ...asArray(payloadKey(block, 'breakpoints')),
    ...asArray(payloadKey(block, 'functionBreakpoints')),
    ...asArray(payloadKey(block, 'instructionBreakpoints')),
    ...asArray(payloadKey(block, 'dataBreakpoints')),
  ];
  if (rows.length === 0) return null;
  return (
    <>
      <SectionTitle>{t('agent.debug.breakpoint')}</SectionTitle>
      <DataTable>
        {rows.map((row, index) => (
          <DataTableRow key={`dbg-b-${index}`}>
            <FixedCell>{scalar(row.line ?? row.name ?? row.dataId)}</FixedCell>
            <FlexCell $grow={3}>{scalar(row.condition)}</FlexCell>
            <FixedCell>{row.verified === true ? t('agent.debug.verified') : t('agent.debug.pending')}</FixedCell>
          </DataTableRow>
        ))}
      </DataTable>
    </>
  );
}

/** 检查组：栈帧/变量/线程/模块优先表格与树形 */
function InspectSection({ block }: { block: DebugViewBlock }) {
  const { t } = useI18n();
  const frames = asArray(payloadKey(block, 'stackFrames'));
  const variables = asArray(payloadKey(block, 'variables'));
  const modules = asArray(payloadKey(block, 'modules'));
  if (frames.length === 0 && variables.length === 0 && modules.length === 0) return null;
  return (
    <>
      <SectionTitle>{t('agent.debug.inspect')}</SectionTitle>
      {frames.length > 0 ? (
        <DataTable>
          <DataTableHead>
            <FixedCell>#</FixedCell>
            <FlexCell $grow={2}>{t('agent.debug.inspect')}</FlexCell>
            <FlexCell $grow={3}>@</FlexCell>
          </DataTableHead>
          {frames.map((frame, index) => (
            <DataTableRow key={`dbg-fr-${index}`}>
              <FixedCell>{scalar(frame.id ?? index)}</FixedCell>
              <FlexCell $grow={2}>{scalar(frame.name)}</FlexCell>
              <FlexCell $grow={3}>
                {scalar(frame.source ? (frame.source as Record<string, unknown>).path : '')}:{scalar(frame.line)}:{scalar(frame.column)}
              </FlexCell>
            </DataTableRow>
          ))}
        </DataTable>
      ) : null}
      {variables.map((variable, index) => (
        <TreeRow key={`dbg-v-${index}`} $depth={0}>
          <FlexCell $grow={2}>{scalar(variable.name)}</FlexCell>
          <FixedCell>{scalar(variable.type)}</FixedCell>
          <FlexCell $grow={3}>{scalar(variable.value)}</FlexCell>
        </TreeRow>
      ))}
      {modules.map((module, index) => (
        <TreeRow key={`dbg-m-${index}`} $depth={0}>
          <FlexCell $grow={2}>{scalar(module.name)}</FlexCell>
          <FlexCell $grow={3}>{scalar(module.path)}</FlexCell>
        </TreeRow>
      ))}
    </>
  );
}

/** 求值组：表达式 + 结果（长结果收起/展开） */
function EvalSection({ block }: { block: DebugViewBlock }) {
  const { t } = useI18n();
  const evaluation = asObject(payloadKey(block, 'evaluation'));
  const [expanded, setExpanded] = useState(false);
  if (!evaluation) return null;
  const resultText = scalar(evaluation.result);
  const truncated = resultText.length > PREVIEW_CHARS;
  return (
    <>
      <SectionTitle>{t('agent.debug.eval')}</SectionTitle>
      <KeyValueRow>
        <KeyValueKey>{t('agent.debug.expression')}</KeyValueKey>
        <KeyValueValue>{scalar(evaluation.expression)}</KeyValueValue>
      </KeyValueRow>
      <KeyValueRow>
        <KeyValueKey>{t('agent.debug.result')}</KeyValueKey>
        <KeyValueValue>{truncated && !expanded ? `${resultText.slice(0, PREVIEW_CHARS)}…` : resultText}</KeyValueValue>
      </KeyValueRow>
      {truncated ? (
        <ExpandToggle type="button" onClick={() => setExpanded((prev) => !prev)}>
          {expanded ? t('agent.debug.collapse') : t('agent.debug.expand')}
        </ExpandToggle>
      ) : null}
    </>
  );
}

/** 内存组：地址 + hex 数据等宽块 */
function MemorySection({ block }: { block: DebugViewBlock }) {
  const { t } = useI18n();
  const address = scalar(payloadKey(block, 'memoryAddress'));
  const data = scalar(payloadKey(block, 'memoryData'));
  const written = payloadKey(block, 'bytesWritten');
  if (address === '' && data === '' && written === null) return null;
  return (
    <>
      <SectionTitle>{t('agent.debug.memory')}</SectionTitle>
      <MonoPre>{[address, data, written !== null ? `bytesWritten: ${scalar(written)}` : ''].filter(Boolean).join('\n')}</MonoPre>
    </>
  );
}

/** 文本/兜底组：output/customBody/fallbackText 等宽块（长文本收起） */
function TextSection({ block }: { block: DebugViewBlock }) {
  const { t } = useI18n();
  const custom = payloadKey(block, 'customBody');
  const customText = custom !== null ? scalar(custom) : '';
  const output = customText || block.fallbackText || scalar(payloadKey(block, 'output'));
  const [expanded, setExpanded] = useState(false);
  const shown = useMemo(
    () => (expanded || output.length <= PREVIEW_CHARS ? output : `${output.slice(0, PREVIEW_CHARS)}…`),
    [expanded, output],
  );
  if (output === '') return <SectionTitle>{t('agent.debug.emptyResult')}</SectionTitle>;
  return (
    <>
      <MonoPre $collapsed={!expanded && output.length > PREVIEW_CHARS}>{shown}</MonoPre>
      {output.length > PREVIEW_CHARS ? (
        <ExpandToggle type="button" onClick={() => setExpanded((prev) => !prev)}>
          {expanded ? t('agent.debug.collapse') : t('agent.debug.expand')}
        </ExpandToggle>
      ) : null}
    </>
  );
}

/** 分组渲染分派（按 block.kind 选择分组组件；未知分组落 TextSection） */
export function DebugSectionRenderer({ block }: { block: DebugViewBlock }) {
  return (
    <Body>
      {block.kind === 'session' ? <SessionSection block={block} /> : null}
      {block.kind === 'flow' ? <FlowSection block={block} /> : null}
      {block.kind === 'breakpoint' ? <BreakpointSection block={block} /> : null}
      {block.kind === 'inspect' ? <InspectSection block={block} /> : null}
      {block.kind === 'eval' ? <EvalSection block={block} /> : null}
      {block.kind === 'memory' ? <MemorySection block={block} /> : null}
      {block.kind === 'text' ? <TextSection block={block} /> : null}
      {/* 结构化缺失时所有分组统一补文本兜底 */}
      {block.kind !== 'text' && block.payload === null && block.fallbackText !== '' ? (
        <TextSection block={block} />
      ) : null}
    </Body>
  );
}
