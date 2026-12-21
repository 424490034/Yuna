/**
 * Writing 编辑器：项目标题与模型、章节 / 场景大纲、场景正文编辑与本地模型写作。
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { ReactElement } from 'react';
import { Button, Input, InputNumber, Select } from 'antd';
import {
  ArrowLeftOutlined,
  PlusOutlined,
  SaveOutlined,
  StopOutlined,
} from '@ant-design/icons';
import styled from 'styled-components';
import type { WritingOutline, WritingSceneStatus } from '../../../../../../../../shared/localLlm/writing';
import type { WritingCheckResult } from '../../../../../../../../shared/localLlm/writing';
import { localLlmTheme as theme } from '../../theme/localLlmTheme';
import { ModeReloadBar } from '../ModeReloadBar';
import type { WritingWorkspaceController } from '../../hooks/useWritingWorkspace';
import { localLlmApi } from '../../apis/localLlmApi';
import { WritingBibleDialog } from './WritingBibleDialog';
import { WritingStateDialog } from './WritingStateDialog';
import { WritingHistoryDialog } from './WritingHistoryDialog';
import { WritingGuidedDialog } from './WritingGuidedDialog';
import { WritingStyleDialog } from './WritingStyleDialog';
import { WritingInterviewDialog } from './WritingInterviewDialog';

// 容器
const Wrap = styled.div`
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
`;

// 顶栏
const Header = styled.header`
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 10px 16px;
  border-bottom: 1px solid ${theme.borderSoft};
`;

// 主体
const Body = styled.div`
  flex: 1;
  min-height: 0;
  display: flex;
`;

// 左栏
const Side = styled.aside`
  width: 260px;
  flex-shrink: 0;
  overflow-y: auto;
  border-right: 1px solid ${theme.borderSoft};
  padding: 12px;
  display: flex;
  flex-direction: column;
  gap: 8px;
`;

// 右栏
const Main = styled.div`
  flex: 1;
  min-width: 0;
  overflow-y: auto;
  padding: 16px 20px;
  display: flex;
  flex-direction: column;
  gap: 10px;
`;

// 章节卡片
const ChapterCard = styled.div`
  border: 1px solid ${theme.borderSoft};
  border-radius: var(--void-radius-sm);
  padding: 6px;
  display: flex;
  flex-direction: column;
  gap: 4px;
`;

// 场景按钮
const SceneButton = styled.button<{ $active: boolean }>`
  border: none;
  text-align: left;
  cursor: pointer;
  padding: 4px 6px;
  border-radius: var(--void-radius-sm);
  background: ${(p) => (p.$active ? theme.selected : 'transparent')};
  color: ${(p) => (p.$active ? theme.accent : theme.textPrimary)};
  font-size: var(--void-font-size-xs);
`;

// 行
const Row = styled.div`
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
`;

// 字段
const Field = styled.label`
  display: flex;
  flex-direction: column;
  gap: 4px;
  color: ${theme.textMuted};
  font-size: var(--void-font-size-xs);
`;

// 提示
const Hint = styled.div`
  color: ${theme.textMuted};
  font-size: var(--void-font-size-xs);
`;

// 错误
const ErrorText = styled(Hint)`
  color: ${theme.danger};
`;

// 任务结果
const ResultBox = styled.div`
  border: 1px solid ${theme.borderSoft};
  border-radius: var(--void-radius-sm);
  padding: 10px 12px;
  background: ${theme.panel};
  white-space: pre-wrap;
  color: ${theme.textPrimary};
  font-size: var(--void-font-size-sm);
  line-height: 1.7;
  max-height: 260px;
  overflow-y: auto;
`;

// 场景状态选项
const STATUS_OPTIONS: { value: WritingSceneStatus; label: string }[] = [
  { value: 'idea', label: '构思' },
  { value: 'beats', label: '节拍' },
  { value: 'draft', label: '草稿' },
  { value: 'revised', label: '修订' },
];

// 生成一个安全 ID（浏览器环境）
function newId(): string {
  return globalThis.crypto.randomUUID();
}

// Writing 编辑器属性
interface WritingEditorProps {
  // 窗口状态
  state: WritingWorkspaceController;
}

// Writing 编辑器
export function WritingEditor(props: WritingEditorProps): ReactElement {
  const { state } = props;
  const projectState = state.state;
  // 本地大纲副本
  const [outline, setOutline] = useState<WritingOutline | null>(null);
  // 本地正文副本
  const [text, setText] = useState('');
  // 项目标题
  const [title, setTitle] = useState('');
  // 模型选项
  const [models, setModels] = useState<{ id: string; name: string; loaded: boolean }[]>([]);
  // 保存中
  const [saving, setSaving] = useState(false);
  // 提示
  const [message, setMessage] = useState<string | null>(null);
  // 设定集窗口是否打开
  const [bibleOpen, setBibleOpen] = useState(false);
  // 状态追踪窗口是否打开
  const [stateOpen, setStateOpen] = useState(false);
  // 检查结果（按场景）
  const [checks, setChecks] = useState<Record<string, WritingCheckResult>>({});
  // 检查中
  const [checking, setChecking] = useState(false);
  // 历史版本窗口是否打开
  const [historyOpen, setHistoryOpen] = useState(false);
  // guided 向导窗口是否打开
  const [guidedOpen, setGuidedOpen] = useState(false);
  // 风格说明窗口是否打开
  const [styleOpen, setStyleOpen] = useState(false);
  // 角色访谈窗口是否打开
  const [interviewOpen, setInterviewOpen] = useState(false);

  // 项目变化时重置本地副本
  useEffect(() => {
    if (!projectState) return;
    setOutline(projectState.outline);
    setTitle(projectState.project.title);
  }, [projectState]);

  // 选中场景变化时载入正文
  useEffect(() => {
    if (!projectState || !state.selectedSceneId) {
      setText('');
      return;
    }
    setText(projectState.texts[state.selectedSceneId] ?? '');
  }, [projectState, state.selectedSceneId]);

  // 读取模型列表
  useEffect(() => {
    void localLlmApi
      .adventureModels()
      .then(setModels)
      .catch(() => undefined);
  }, []);

  // 读取已保存的检查结果
  useEffect(() => {
    if (!projectState) return;
    void localLlmApi
      .writingChecks(projectState.project.id)
      .then(setChecks)
      .catch(() => undefined);
  }, [projectState]);

  // 当前场景及其章节
  const current = useMemo(() => {
    if (!outline) return null;
    for (const chapter of outline.chapters) {
      const scene = chapter.scenes.find((item) => item.id === state.selectedSceneId);
      if (scene) return { chapter, scene };
    }
    return null;
  }, [outline, state.selectedSceneId]);

  // 更新当前场景
  const patchScene = useCallback(
    (patch: Partial<{ title: string; beats: string; summary: string; status: WritingSceneStatus; targetWords: number | null }>) => {
      if (!outline || !current) return;
      setOutline({
        ...outline,
        chapters: outline.chapters.map((chapter) =>
          chapter.id === current.chapter.id
            ? {
                ...chapter,
                scenes: chapter.scenes.map((scene) =>
                  scene.id === current.scene.id ? { ...scene, ...patch } : scene,
                ),
              }
            : chapter,
        ),
      });
    },
    [current, outline],
  );

  // 添加场景
  const addScene = useCallback(
    (chapterId: string) => {
      if (!outline) return;
      const sceneId = newId();
      setOutline({
        ...outline,
        chapters: outline.chapters.map((chapter) =>
          chapter.id === chapterId
            ? {
                ...chapter,
                scenes: [
                  ...chapter.scenes,
                  {
                    id: sceneId,
                    title: `场景 ${chapter.scenes.length + 1}`,
                    beats: '',
                    summary: '',
                    status: 'idea',
                    targetWords: null,
                  },
                ],
              }
            : chapter,
        ),
      });
      state.selectScene(sceneId);
    },
    [outline, state],
  );

  // 添加章节
  const addChapter = useCallback(() => {
    if (!outline) return;
    const chapterId = newId();
    const sceneId = newId();
    setOutline({
      ...outline,
      chapters: [
        ...outline.chapters,
        {
          id: chapterId,
          title: `第 ${outline.chapters.length + 1} 章`,
          act: '',
          summary: '',
          scenes: [
            {
              id: sceneId,
              title: '场景 1',
              beats: '',
              summary: '',
              status: 'idea',
              targetWords: null,
            },
          ],
        },
      ],
    });
    state.selectScene(sceneId);
  }, [outline, state]);

  // 保存大纲
  const saveOutline = useCallback(async () => {
    if (!outline) return;
    setSaving(true);
    setMessage(null);
    await state.saveOutline(outline);
    setSaving(false);
    setMessage('大纲已保存');
  }, [outline, state]);

  // 保存正文
  const saveText = useCallback(async () => {
    if (!state.selectedSceneId) return;
    setSaving(true);
    setMessage(null);
    await state.saveScene(state.selectedSceneId, text);
    setSaving(false);
    setMessage('正文已保存');
  }, [state, text]);

  // 检查当前场景
  const runCheck = useCallback(async () => {
    if (!projectState || !state.selectedSceneId || checking) return;
    setChecking(true);
    try {
      const result = await localLlmApi.writingCheck(
        projectState.project.id,
        state.selectedSceneId,
      );
      setChecks((previous) => ({ ...previous, [result.sceneId]: result }));
    } catch {
      setMessage('检查失败');
    } finally {
      setChecking(false);
    }
  }, [checking, projectState, state.selectedSceneId]);

  // 把总结结果写入场景或章节概要
  const applySummary = useCallback(async () => {
    const finished = state.job;
    if (!finished || !finished.text || !outline || !current) return;
    let next = outline;
    if (finished.kind === 'summarizeScene') {
      next = {
        ...outline,
        chapters: outline.chapters.map((chapter) =>
          chapter.id === current.chapter.id
            ? {
                ...chapter,
                scenes: chapter.scenes.map((scene) =>
                  scene.id === current.scene.id ? { ...scene, summary: finished.text } : scene,
                ),
              }
            : chapter,
        ),
      };
    } else if (finished.kind === 'summarizeChapter') {
      next = {
        ...outline,
        chapters: outline.chapters.map((chapter) =>
          chapter.id === current.chapter.id ? { ...chapter, summary: finished.text } : chapter,
        ),
      };
    } else {
      return;
    }
    setOutline(next);
    await state.saveOutline(next);
    state.clearJob();
  }, [current, outline, state]);

  // 保存项目标题
  const saveTitle = useCallback(() => {
    if (projectState && title.trim() && title !== projectState.project.title) {
      void state.updateProject({ title: title.trim() });
    }
  }, [projectState, state, title]);

  if (!projectState || !outline) {
    return <Wrap />;
  }

  const running = state.job !== null && ['queued', 'preparing', 'writing'].includes(state.job.status);
  const checkResult = state.selectedSceneId ? (checks[state.selectedSceneId] ?? null) : null;

  return (
    <Wrap>
      <Header>
        <Button
          type="text"
          shape="circle"
          size="small"
          icon={<ArrowLeftOutlined />}
          title="返回项目列表"
          aria-label="返回项目列表"
          onClick={state.closeProject}
        />
        <Input
          size="small"
          value={title}
          onChange={(event) => setTitle(event.target.value)}
          onBlur={saveTitle}
          onPressEnter={saveTitle}
        />
        <Select
          size="small"
          value={projectState.project.modelId ?? ''}
          options={[
            { value: '', label: '使用当前已加载的模型' },
            ...models.map((item) => ({
              value: item.id,
              label: `${item.name}${item.loaded ? '（已加载）' : ''}`,
            })),
          ]}
          onChange={(value: string) => void state.updateProject({ modelId: value || null })}
        />
        <Button size="small" onClick={() => setBibleOpen(true)}>
          设定集
        </Button>
        <Button size="small" onClick={() => setStateOpen(true)}>
          状态
        </Button>
        <Button size="small" onClick={() => setHistoryOpen(true)}>
          历史
        </Button>
        <Button size="small" onClick={() => setGuidedOpen(true)}>
          向导
        </Button>
        <Button size="small" onClick={() => setStyleOpen(true)}>
          风格
        </Button>
        <Button size="small" onClick={() => setInterviewOpen(true)}>
          访谈
        </Button>
      </Header>
      <ModeReloadBar mode="writing" modelId={projectState.project.modelId} />
      <Body>
        <Side>
          {outline.chapters.map((chapter) => (
            <ChapterCard key={chapter.id}>
              <Input
                size="small"
                value={chapter.title}
                onChange={(event) =>
                  setOutline({
                    ...outline,
                    chapters: outline.chapters.map((item) =>
                      item.id === chapter.id ? { ...item, title: event.target.value } : item,
                    ),
                  })
                }
              />
              {chapter.scenes.map((scene) => (
                <SceneButton
                  key={scene.id}
                  type="button"
                  $active={scene.id === state.selectedSceneId}
                  onClick={() => state.selectScene(scene.id)}
                >
                  {scene.title || '未命名场景'}
                </SceneButton>
              ))}
              <Button
                size="small"
                type="text"
                icon={<PlusOutlined />}
                onClick={() => addScene(chapter.id)}
              >
                添加场景
              </Button>
            </ChapterCard>
          ))}
          <Button size="small" icon={<PlusOutlined />} onClick={addChapter}>
            添加章节
          </Button>
          <Button size="small" icon={<SaveOutlined />} loading={saving} onClick={() => void saveOutline()}>
            保存大纲
          </Button>
        </Side>
        <Main>
          {current ? (
            <>
              <Row>
                <Field>
                  <span>场景标题</span>
                  <Input
                    value={current.scene.title}
                    onChange={(event) => patchScene({ title: event.target.value })}
                  />
                </Field>
                <Field>
                  <span>状态</span>
                  <Select
                    value={current.scene.status}
                    options={STATUS_OPTIONS}
                    onChange={(status: WritingSceneStatus) => patchScene({ status })}
                  />
                </Field>
                <Field>
                  <span>目标字数</span>
                  <InputNumber
                    value={current.scene.targetWords}
                    min={0}
                    onChange={(value) => patchScene({ targetWords: typeof value === 'number' ? value : null })}
                  />
                </Field>
              </Row>
              <Field>
                <span>场景计划 / 节拍</span>
                <Input.TextArea
                  rows={3}
                  value={current.scene.beats}
                  onChange={(event) => patchScene({ beats: event.target.value })}
                />
              </Field>
              <Field>
                <span>已写内容摘要</span>
                <Input.TextArea
                  rows={2}
                  value={current.scene.summary}
                  onChange={(event) => patchScene({ summary: event.target.value })}
                />
              </Field>
              <Field>
                <span>场景正文（{text.length} 字）</span>
                <Input.TextArea
                  rows={14}
                  value={text}
                  onChange={(event) => setText(event.target.value)}
                />
              </Field>
              <Row>
                <Button
                  type="primary"
                  icon={<SaveOutlined />}
                  loading={saving}
                  onClick={() => void saveText()}
                >
                  保存正文
                </Button>
                <Button
                  loading={running}
                  disabled={running}
                  onClick={() => void state.startWrite('draft')}
                >
                  起草本场景
                </Button>
                <Button
                  disabled={running}
                  onClick={() => void state.startWrite('continue')}
                >
                  续写
                </Button>
                <Button disabled={running} onClick={() => void state.startWrite('rewrite')}>
                  改写
                </Button>
                <Button disabled={running} onClick={() => void state.startWrite('dialogue')}>
                  对话化
                </Button>
                <Button disabled={running} onClick={() => void state.startWrite('expand')}>
                  扩写
                </Button>
                <Button disabled={running} onClick={() => void state.startWrite('condense')}>
                  压缩
                </Button>
                <Button disabled={running} onClick={() => void state.startWrite('summarizeScene')}>
                  总结场景
                </Button>
                <Button disabled={running} onClick={() => void state.startWrite('summarizeChapter')}>
                  总结章节
                </Button>
                <Button loading={checking} disabled={checking || running} onClick={() => void runCheck()}>
                  检查连续性
                </Button>
                {running ? (
                  <Button icon={<StopOutlined />} onClick={() => void state.abort()}>
                    停止
                  </Button>
                ) : null}
              </Row>
              {state.job ? (
                <Hint>
                  任务状态：{state.job.status}
                  {state.job.error ? ` · ${state.job.error}` : ''}
                  {state.job.warnings.length ? ` · ${state.job.warnings.join(' ')}` : ''}
                </Hint>
              ) : null}
              {state.job?.status === 'done' && state.job.text ? (
                <>
                  <ResultBox aria-label="模型生成的正文">{state.job.text}</ResultBox>
                  {state.job.kind === 'summarizeScene' || state.job.kind === 'summarizeChapter' ? (
                    <Row>
                      <Button type="primary" size="small" onClick={() => void applySummary()}>
                        {state.job.kind === 'summarizeScene' ? '写入场景概要' : '写入章节概要'}
                      </Button>
                      <Button size="small" onClick={state.clearJob}>
                        放弃
                      </Button>
                    </Row>
                  ) : (
                    <Row>
                      <Button
                        type="primary"
                        size="small"
                        onClick={() => void state.applyJobResult('append')}
                      >
                        追加到正文
                      </Button>
                      <Button size="small" onClick={() => void state.applyJobResult('replace')}>
                        替换正文
                      </Button>
                      <Button size="small" onClick={state.clearJob}>
                        放弃
                      </Button>
                    </Row>
                  )}
                </>
              ) : null}
              {checkResult ? (
                <ResultBox aria-label="场景检查结果">
                  {checkResult.findings.length === 0
                    ? '检查完成：没有发现问题。'
                    : checkResult.findings
                        .map(
                          (finding, index) =>
                            `${index + 1}. [${finding.type}] ${finding.problem}\n   引用：${finding.quote}${
                              finding.conflictsWith ? `\n   冲突：${finding.conflictsWith}` : ''
                            }${finding.suggestion ? `\n   建议：${finding.suggestion}` : ''}`,
                        )
                        .join('\n\n')}
                </ResultBox>
              ) : null}
              {message ? <Hint>{message}</Hint> : null}
              {state.error ? <ErrorText>{state.error}</ErrorText> : null}
            </>
          ) : (
            <Hint>在左侧选择或添加一个场景。</Hint>
          )}
        </Main>
      </Body>
      {projectState ? (
        <WritingBibleDialog
          open={bibleOpen}
          onClose={() => setBibleOpen(false)}
          projectId={projectState.project.id}
          bible={projectState.bible ?? []}
          onChanged={() => {
            void state.refreshProject();
          }}
        />
      ) : null}
      {projectState ? (
        <WritingStateDialog
          open={stateOpen}
          onClose={() => setStateOpen(false)}
          projectId={projectState.project.id}
          state={projectState.state ?? []}
          bible={projectState.bible ?? []}
          outline={projectState.outline}
          currentSceneId={state.selectedSceneId}
          onChanged={() => {
            void state.refreshProject();
          }}
        />
      ) : null}
      {projectState ? (
        <WritingHistoryDialog
          open={historyOpen}
          onClose={() => setHistoryOpen(false)}
          projectId={projectState.project.id}
          sceneId={state.selectedSceneId}
          onRestored={(restored) => {
            setText(restored);
            void state.refreshProject();
          }}
        />
      ) : null}
      {projectState ? (
        <WritingGuidedDialog
          open={guidedOpen}
          onClose={() => setGuidedOpen(false)}
          projectId={projectState.project.id}
          state={projectState}
          saveOutline={state.saveOutline}
          selectScene={state.selectScene}
          refreshProject={state.refreshProject}
        />
      ) : null}
      {projectState ? (
        <WritingStyleDialog
          open={styleOpen}
          onClose={() => setStyleOpen(false)}
          projectId={projectState.project.id}
          style={projectState.style ?? ''}
          onSaved={() => {
            void state.refreshProject();
          }}
        />
      ) : null}
      {projectState ? (
        <WritingInterviewDialog
          open={interviewOpen}
          onClose={() => setInterviewOpen(false)}
          projectId={projectState.project.id}
          bible={projectState.bible ?? []}
        />
      ) : null}
    </Wrap>
  );
}
