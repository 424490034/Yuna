/**
 * Writing 右侧面板：场景信息、检查、状态、设定与项目几个分页。
 */
import { useMemo, useState } from 'react';
import type { ReactElement } from 'react';
import { Button } from 'antd';
import type {
  WritingBibleEntry,
  WritingChapter,
  WritingCheckResult,
  WritingOutline,
  WritingScene,
  WritingStateFact,
} from '../../../../../../../../shared/localLlm/writing';
import type { SceneFieldPatch } from './writingSidePanelHelpers';
import { WRITING_STATE_KIND_LABELS } from '../../../../../../../../shared/localLlm/writingState';
import { Panel, Tabs, TabButton, Body, Row, Hint, Card, CardTitle, StatRow } from './writingSidePanelStyled';
import { SideContextTab } from './SideContextTab';
import { SideSceneTab } from './SideSceneTab';
import { SideChecksTab } from './SideChecksTab';
import { useLocalLlmT } from '../../i18n/useLocalLlmT';

// 分页
type PanelTab = 'scene' | 'context' | 'checks' | 'state' | 'bible' | 'project';

// 分页定义
const TABS: { id: PanelTab; labelKey: string }[] = [
  { id: 'scene', labelKey: 'llm.场景' },
  { id: 'context', labelKey: 'llm.上下文' },
  { id: 'checks', labelKey: 'llm.检查' },
  { id: 'state', labelKey: 'llm.状态' },
  { id: 'bible', labelKey: 'llm.设定' },
  { id: 'project', labelKey: 'llm.项目' },
];

// 设定条目类型标签
const BIBLE_KIND_LABELS: Record<WritingBibleEntry['kind'], string> = {
  character: 'llm.角色',
  place: 'llm.地点',
  lore: 'llm.设定',
  other: 'llm.其他',
};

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
  onPatchScene: (patch: SceneFieldPatch) => void;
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
  // 翻译函数
  const t = useLocalLlmT();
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

  return (
    <Panel>
      <Tabs role="tablist" aria-label={t('llm.写作侧栏')}>
        {TABS.map((item) => (
          <TabButton
            key={item.id}
            type="button"
            role="tab"
            aria-selected={tab === item.id}
            $active={tab === item.id}
            onClick={() => setTab(item.id)}
          >
            {t(item.labelKey)}
            {item.id === 'checks' && props.checkResult?.findings.length
              ? ` (${props.checkResult.findings.length})`
              : ''}
          </TabButton>
        ))}
      </Tabs>
      <Body role="tabpanel">
        {tab === 'scene' && props.scene && props.chapter ? (
          <SideSceneTab
            scene={props.scene}
            chapter={props.chapter}
            characterOptions={characterOptions}
            bibleOptions={bibleOptions}
            onPatchScene={props.onPatchScene}
            onPatchChapter={props.onPatchChapter}
          />
        ) : null}
        {tab === 'context' ? (
          <SideContextTab triggered={props.triggered} promptPreview={props.promptPreview} />
        ) : null}
        {tab === 'checks' ? (
          <SideChecksTab
            checkResult={props.checkResult}
            checking={props.checking}
            textHash={props.textHash}
            onRunCheck={props.onRunCheck}
            onDismissFinding={props.onDismissFinding}
          />
        ) : null}
        {tab === 'state' ? (
          <>
            <Row>
              <Button size="small" onClick={props.onOpenState}>
                {t('llm.打开状态追踪')}
              </Button>
            </Row>
            {activeFacts.length === 0 ? (
              <Hint>{t('llm.还没有生效中的状态事实。')}</Hint>
            ) : (
              activeFacts.map((fact) => (
                <Card key={fact.id}>
                  <CardTitle>
                    {names.get(fact.entity) ?? fact.entity} · {t(`llm.${WRITING_STATE_KIND_LABELS[fact.kind]}`)}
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
                {t('llm.打开设定集')}
              </Button>
            </Row>
            {props.bible.length === 0 ? (
              <Hint>{t('llm.还没有设定条目。')}</Hint>
            ) : (
              props.bible.map((entry) => (
                <Card key={entry.id}>
                  <CardTitle>{entry.name}</CardTitle>
                  <Hint>
                    {t(BIBLE_KIND_LABELS[entry.kind])}
                    {entry.always ? ` · ${t('llm.常驻')}` : ''}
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
                <span>{t('llm.章节')}</span>
                <span>{props.outline.chapters.length}</span>
              </StatRow>
              <StatRow>
                <span>{t('llm.场景')}</span>
                <span>{props.outline.chapters.reduce((sum, chapter) => sum + chapter.scenes.length, 0)}</span>
              </StatRow>
              <StatRow>
                <span>{t('llm.当前场景字数')}</span>
                <span>{props.wordCount}</span>
              </StatRow>
            </Card>
            <Row>
              <Button size="small" onClick={props.onOpenGuided}>
                {t('llm.写作向导')}
              </Button>
              <Button size="small" onClick={props.onOpenStyle}>
                {t('llm.风格说明')}
              </Button>
              <Button size="small" onClick={props.onOpenInterview}>
                {t('llm.角色访谈')}
              </Button>
              <Button size="small" onClick={props.onOpenHistory}>
                {t('llm.历史版本')}
              </Button>
              <Button size="small" onClick={props.onOpenExport}>
                {t('llm.导出全书')}
              </Button>
            </Row>
            <Hint>{t('llm.写作提示词会带上设定集（按触发 / 常驻）、生效中的状态事实与风格说明。')}</Hint>
          </>
        ) : null}
      </Body>
    </Panel>
  );
}
