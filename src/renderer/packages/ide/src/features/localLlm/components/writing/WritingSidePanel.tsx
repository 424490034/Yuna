/**
 * Writing 右侧面板：场景信息、检查、状态、设定与项目几个分页。
 */
import { useMemo, useState } from 'react';
import type { ReactElement } from 'react';
import { Button, Input, InputNumber, Select } from 'antd';
import styled from 'styled-components';
import type {
  WritingBibleEntry,
  WritingChapter,
  WritingCheckResult,
  WritingFindingType,
  WritingOutline,
  WritingScene,
  WritingSceneStatus,
  WritingStateFact,
} from '../../../../../../../../shared/localLlm/writing';
import { WRITING_STATE_KIND_LABELS } from '../../../../../../../../shared/localLlm/writingState';
import { localLlmTheme as theme } from '../../theme/localLlmTheme';

// 分页
type PanelTab = 'scene' | 'context' | 'checks' | 'state' | 'bible' | 'project';

// 分页定义
const TABS: { id: PanelTab; label: string }[] = [
  { id: 'scene', label: '场景' },
  { id: 'context', label: '上下文' },
  { id: 'checks', label: '检查' },
  { id: 'state', label: '状态' },
  { id: 'bible', label: '设定' },
  { id: 'project', label: '项目' },
];

// 场景状态选项
const STATUS_OPTIONS: { value: WritingSceneStatus; label: string }[] = [
  { value: 'idea', label: '构思' },
  { value: 'beats', label: '节拍' },
  { value: 'draft', label: '草稿' },
  { value: 'revised', label: '修订' },
];

// 发现类型标签
const FINDING_LABELS: Record<WritingFindingType, string> = {
  continuity: '连续性',
  character: '角色',
  timeline: '时间线',
  pov: '视角',
  tense: '时态',
  other: '其他',
};

// 设定条目类型标签
const BIBLE_KIND_LABELS: Record<WritingBibleEntry['kind'], string> = {
  character: '角色',
  place: '地点',
  lore: '设定',
  other: '其他',
};

// 侧栏
const Panel = styled.aside`
  width: 340px;
  flex-shrink: 0;
  display: flex;
  flex-direction: column;
  min-height: 0;
  border-left: 1px solid ${theme.borderSoft};
  background: ${theme.panel};
`;

// 分页条
const Tabs = styled.div`
  display: flex;
  gap: 2px;
  padding: 6px;
  border-bottom: 1px solid ${theme.borderSoft};
`;

// 分页按钮
const TabButton = styled.button<{ $active: boolean }>`
  flex: 1;
  border: none;
  cursor: pointer;
  padding: 6px 0;
  border-radius: var(--void-radius-sm);
  font-size: var(--void-font-size-xs);
  font-weight: var(--void-font-weight-medium);
  background: ${(p) => (p.$active ? theme.selected : 'transparent')};
  color: ${(p) => (p.$active ? theme.accent : theme.textMuted)};
`;

// 分页内容
const Body = styled.div`
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 12px;
  display: flex;
  flex-direction: column;
  gap: 10px;
`;

// 字段
const Field = styled.label`
  display: flex;
  flex-direction: column;
  gap: 4px;
  color: ${theme.textMuted};
  font-size: var(--void-font-size-xs);
`;

// 行
const Row = styled.div`
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
`;

// 提示
const Hint = styled.div`
  color: ${theme.textMuted};
  font-size: var(--void-font-size-xs);
  line-height: 1.6;
`;

// 提示词预览
const PromptBox = styled.pre`
  margin: 0;
  padding: 10px 12px;
  border: 1px solid ${theme.borderSoft};
  border-radius: var(--void-radius-sm);
  background: ${theme.overlay};
  color: ${theme.textPrimary};
  font-size: var(--void-font-size-xs);
  line-height: 1.7;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  max-height: 460px;
  overflow-y: auto;
`;

// 卡片
const Card = styled.div`
  border: 1px solid ${theme.borderSoft};
  border-radius: var(--void-radius-sm);
  padding: 8px 10px;
  display: flex;
  flex-direction: column;
  gap: 4px;
  background: ${theme.overlay};
`;

// 卡片标题
const CardTitle = styled.div`
  color: ${theme.textPrimary};
  font-size: var(--void-font-size-xs);
  font-weight: var(--void-font-weight-semibold);
`;

// 检查发现卡片
const FindingCard = styled(Card)`
  border-left: 3px solid ${theme.warning};
`;

// 统计行
const StatRow = styled.div`
  display: flex;
  justify-content: space-between;
  color: ${theme.textMuted};
  font-size: var(--void-font-size-xs);
`;

// 侧栏属性
interface WritingSidePanelProps {
  chapter: WritingChapter | null;
  scene: WritingScene | null;
  outline: WritingOutline;
  sceneId: string | null;
  checkResult: WritingCheckResult | null;
  stateFacts: WritingStateFact[];
  bible: WritingBibleEntry[];
  wordCount: number;
  checking: boolean;
  // 发给模型的用户消息预览
  promptPreview: string;
  // 本次命中的设定条目（名称 + 原因）
  triggered: { name: string; reason: string }[];
  // 当前正文的指纹（用于判断检查结果是否过期）
  textHash: string;
  onPatchScene: (
    patch: Partial<{
      title: string;
      beats: string;
      summary: string;
      status: WritingSceneStatus;
      targetWords: number | null;
      pov: string | null;
      present: string[];
      sticky: string[];
    }>,
  ) => void;
  onPatchChapter: (patch: Partial<{ title: string; act: string; summary: string }>) => void;
  onRunCheck: () => void;
  // 忽略一条检查发现（按原始索引）
  onDismissFinding: (index: number) => void;
  onOpenState: () => void;
  onOpenBible: () => void;
  onOpenGuided: () => void;
  onOpenStyle: () => void;
  onOpenInterview: () => void;
  onOpenHistory: () => void;
  onOpenExport: () => void;
}

// Writing 右侧面板
export function WritingSidePanel(props: WritingSidePanelProps): ReactElement {
  // 当前分页
  const [tab, setTab] = useState<PanelTab>('scene');

  // 设定条目名字
  const names = useMemo(
    () => new Map(props.bible.map((entry) => [entry.id, entry.name])),
    [props.bible],
  );
  // 当前场景生效的状态事实
  const activeFacts = useMemo(
    () => props.stateFacts.filter((fact) => fact.until === null),
    [props.stateFacts],
  );
  // 角色选项
  const characterOptions = useMemo(
    () =>
      props.bible
        .filter((entry) => entry.kind === 'character')
        .map((entry) => ({ value: entry.id, label: entry.name })),
    [props.bible],
  );
  // 全部设定条目选项
  const bibleOptions = useMemo(
    () => props.bible.map((entry) => ({ value: entry.id, label: entry.name })),
    [props.bible],
  );

  // 命中原因的中文说明
  const reasonLabel = (reason: string): string => {
    if (reason === 'always') return '常驻';
    if (reason === 'pov') return '视角人物';
    if (reason === 'present') return '在场';
    if (reason === 'sticky') return '固定带入';
    if (reason.startsWith('trigger: ')) return `关键词 ${reason.slice('trigger: '.length)}`;
    if (reason.startsWith('via: ')) return `由 ${reason.slice('via: '.length)} 带出`;
    return reason;
  };
  // 未忽略的检查发现
  const visibleFindings = useMemo(
    () =>
      (props.checkResult?.findings ?? [])
        .map((finding, index) => ({ finding, index }))
        .filter(({ finding }) => !finding.dismissed),
    [props.checkResult],
  );

  return (
    <Panel>
      <Tabs role="tablist" aria-label="写作侧栏">
        {TABS.map((item) => (
          <TabButton
            key={item.id}
            type="button"
            role="tab"
            aria-selected={tab === item.id}
            $active={tab === item.id}
            onClick={() => setTab(item.id)}
          >
            {item.label}
            {item.id === 'checks' && props.checkResult?.findings.length
              ? ` (${props.checkResult.findings.length})`
              : ''}
          </TabButton>
        ))}
      </Tabs>
      <Body role="tabpanel">
        {tab === 'scene' && props.scene && props.chapter ? (
          <>
            <Field>
              <span>场景标题</span>
              <Input
                value={props.scene.title}
                onChange={(event) => props.onPatchScene({ title: event.target.value })}
              />
            </Field>
            <Field>
              <span>状态</span>
              <Select
                value={props.scene.status}
                options={STATUS_OPTIONS}
                onChange={(status: WritingSceneStatus) => props.onPatchScene({ status })}
              />
            </Field>
            <Field>
              <span>目标字数</span>
              <InputNumber
                value={props.scene.targetWords}
                min={0}
                onChange={(value) =>
                  props.onPatchScene({ targetWords: typeof value === 'number' ? value : null })
                }
              />
            </Field>
            <Field>
              <span>视角人物（POV）</span>
              <Select
                allowClear
                value={props.scene.pov ?? undefined}
                placeholder="不指定"
                options={characterOptions}
                onChange={(value?: string) => props.onPatchScene({ pov: value ?? null })}
              />
            </Field>
            <Field>
              <span>在场人物</span>
              <Select
                mode="multiple"
                allowClear
                value={props.scene.present ?? []}
                placeholder="选择在场人物"
                options={characterOptions}
                onChange={(value: string[]) => props.onPatchScene({ present: value })}
              />
            </Field>
            <Field>
              <span>固定带入的设定</span>
              <Select
                mode="multiple"
                allowClear
                value={props.scene.sticky ?? []}
                placeholder="选择总是带入提示词的条目"
                options={bibleOptions}
                onChange={(value: string[]) => props.onPatchScene({ sticky: value })}
              />
            </Field>
            <Field>
              <span>场景计划 / 节拍</span>
              <Input.TextArea
                rows={4}
                value={props.scene.beats}
                onChange={(event) => props.onPatchScene({ beats: event.target.value })}
              />
            </Field>
            <Field>
              <span>已写内容摘要</span>
              <Input.TextArea
                rows={3}
                value={props.scene.summary}
                onChange={(event) => props.onPatchScene({ summary: event.target.value })}
              />
            </Field>
            <Field>
              <span>章节分组（如「第一幕」）</span>
              <Input
                value={props.chapter.act ?? ''}
                onChange={(event) => props.onPatchChapter({ act: event.target.value })}
              />
            </Field>
            <Field>
              <span>章节摘要（{props.chapter.title || '未命名章节'}）</span>
              <Input.TextArea
                rows={3}
                value={props.chapter.summary}
                onChange={(event) => props.onPatchChapter({ summary: event.target.value })}
              />
            </Field>
          </>
        ) : null}
        {tab === 'context' ? (
          <>
            {props.triggered.length > 0 ? (
              <>
                <Hint>本次命中的设定条目：</Hint>
                {props.triggered.map((item) => (
                  <Card key={item.name}>
                    <CardTitle>{item.name}</CardTitle>
                    <Hint>{reasonLabel(item.reason)}</Hint>
                  </Card>
                ))}
              </>
            ) : null}
            <Hint>
              发给模型的用户消息预览（不含系统提示与模式附加提示词）。包含章节 / 场景信息、设定集、状态事实与正文。
            </Hint>
            <PromptBox aria-label="提示词预览">
              {props.promptPreview || '选择一个场景后显示。'}
            </PromptBox>
          </>
        ) : null}
        {tab === 'checks' ? (
          <>
            <Row>
              <Button size="small" loading={props.checking} disabled={props.checking} onClick={props.onRunCheck}>
                检查当前场景
              </Button>
            </Row>
            {!props.checkResult ? (
              <Hint>还没有检查结果。检查会对照风格、设定集、前文与状态事实，报告连续性问题。</Hint>
            ) : (
              <>
                {props.checkResult.textHash && props.checkResult.textHash !== props.textHash ? (
                  <Hint>正文在检查后有修改，以下结果可能已过期，可重新检查。</Hint>
                ) : null}
                {visibleFindings.length === 0 ? (
                  <Hint>检查完成：没有发现问题。</Hint>
                ) : visibleFindings.map(({ finding, index }) => (
                  <FindingCard key={`${index}-${finding.quote}`}>
                    <CardTitle>
                      {FINDING_LABELS[finding.type]} · {finding.problem}
                    </CardTitle>
                    <Hint>引用：{finding.quote}</Hint>
                    {finding.conflictsWith ? <Hint>冲突：{finding.conflictsWith}</Hint> : null}
                    {finding.suggestion ? <Hint>建议：{finding.suggestion}</Hint> : null}
                    <Row>
                      <Button size="small" onClick={() => props.onDismissFinding(index)}>
                        忽略
                      </Button>
                    </Row>
                  </FindingCard>
                ))}
              </>
            )}
          </>
        ) : null}
        {tab === 'state' ? (
          <>
            <Row>
              <Button size="small" onClick={props.onOpenState}>
                打开状态追踪
              </Button>
            </Row>
            {activeFacts.length === 0 ? (
              <Hint>还没有生效中的状态事实。</Hint>
            ) : (
              activeFacts.map((fact) => (
                <Card key={fact.id}>
                  <CardTitle>
                    {names.get(fact.entity) ?? fact.entity} · {WRITING_STATE_KIND_LABELS[fact.kind]}
                  </CardTitle>
                  <Hint>{fact.value}</Hint>
                </Card>
              ))
            )}
          </>
        ) : null}
        {tab === 'bible' ? (
          <>
            <Row>
              <Button size="small" onClick={props.onOpenBible}>
                打开设定集
              </Button>
            </Row>
            {props.bible.length === 0 ? (
              <Hint>还没有设定条目。</Hint>
            ) : (
              props.bible.map((entry) => (
                <Card key={entry.id}>
                  <CardTitle>{entry.name}</CardTitle>
                  <Hint>
                    {BIBLE_KIND_LABELS[entry.kind]}
                    {entry.always ? ' · 常驻' : ''}
                  </Hint>
                </Card>
              ))
            )}
          </>
        ) : null}
        {tab === 'project' ? (
          <>
            <Card>
              <StatRow>
                <span>章节</span>
                <span>{props.outline.chapters.length}</span>
              </StatRow>
              <StatRow>
                <span>场景</span>
                <span>{props.outline.chapters.reduce((sum, chapter) => sum + chapter.scenes.length, 0)}</span>
              </StatRow>
              <StatRow>
                <span>当前场景字数</span>
                <span>{props.wordCount}</span>
              </StatRow>
            </Card>
            <Row>
              <Button size="small" onClick={props.onOpenGuided}>
                写作向导
              </Button>
              <Button size="small" onClick={props.onOpenStyle}>
                风格说明
              </Button>
              <Button size="small" onClick={props.onOpenInterview}>
                角色访谈
              </Button>
              <Button size="small" onClick={props.onOpenHistory}>
                历史版本
              </Button>
              <Button size="small" onClick={props.onOpenExport}>
                导出全书
              </Button>
            </Row>
            <Hint>写作提示词会带上设定集（按触发 / 常驻）、生效中的状态事实与风格说明。</Hint>
          </>
        ) : null}
      </Body>
    </Panel>
  );
}
