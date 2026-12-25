/**
 * Writing 编辑器：组装标题栏、大纲、正文、工具条、结果与弹窗集合。
 */
import { useCallback, useState } from 'react';
import { Switch } from 'antd';
import type { ReactElement } from 'react';
import type { WritingWorkspaceController } from '../../hooks/useWritingWorkspace';
import { useWritingEditor } from '../../hooks/useWritingEditor';
import { ModeReloadBar } from '../ModeReloadBar';
import { WritingBibleDialog } from './WritingBibleDialog';
import { WritingStateDialog } from './WritingStateDialog';
import { WritingHistoryDialog } from './WritingHistoryDialog';
import { WritingGuidedDialog } from './WritingGuidedDialog';
import { WritingStyleDialog } from './WritingStyleDialog';
import { WritingInterviewDialog } from './WritingInterviewDialog';
import { WritingExportDialog } from './WritingExportDialog';
import { WritingSidePanel } from './WritingSidePanel';
import { WritingHeader } from './WritingHeader';
import { WritingOutlinePanel } from './WritingOutlinePanel';
import { WritingSceneBar } from './WritingSceneBar';
import { WritingToolbar } from './WritingToolbar';
import { WritingResultPanel } from './WritingResultPanel';
import { WritingProseArea } from './WritingProseArea';
import { Wrap, Body, Side, Main, EmptyHint, StatusBar, StatusSpacer } from './writingEditorStyled';
import { useLocalLlmT } from '../../i18n/useLocalLlmT';

// Writing 编辑器属性
interface WritingEditorProps {
  // 窗口状态
  state: WritingWorkspaceController;
}

// Writing 编辑器
export function WritingEditor(props: WritingEditorProps): ReactElement {
  const { state } = props;
  // 翻译函数
  const t = useLocalLlmT();
  // 提示
  const [message, setMessage] = useState<string | null>(null);
  // 联网资料开关
  const [webSearch, setWebSearch] = useState(false);
  // 设定集窗口是否打开
  const [bibleOpen, setBibleOpen] = useState(false);
  // 状态追踪窗口是否打开
  const [stateOpen, setStateOpen] = useState(false);
  // 历史版本窗口是否打开
  const [historyOpen, setHistoryOpen] = useState(false);
  // guided 向导窗口是否打开
  const [guidedOpen, setGuidedOpen] = useState(false);
  // 风格说明窗口是否打开
  const [styleOpen, setStyleOpen] = useState(false);
  // 角色访谈窗口是否打开
  const [interviewOpen, setInterviewOpen] = useState(false);
  // 导出窗口是否打开
  const [exportOpen, setExportOpen] = useState(false);

  // 编辑器视图状态
  const editor = useWritingEditor({ state, setMessage });

  // 历史恢复
  const onRestored = useCallback(
    (restored: string) => {
      editor.setText(restored);
      void state.refreshProject();
    },
    [editor, state],
  );

  if (!editor.projectState || !editor.outline) {
    return <Wrap />;
  }
  const projectState = editor.projectState;
  const outline = editor.outline;
  // 外部改动项标签
  const changedLabels: string[] = [];
  if (projectState.changed?.project) changedLabels.push(t('llm.项目信息'));
  if (projectState.changed?.outline) changedLabels.push(t('llm.大纲'));
  if (projectState.changed?.scenes.length) {
    changedLabels.push(t('llm.{{p0}} 个场景正文', { p0: projectState.changed.scenes.length }));
  }

  return (
    <Wrap>
      <WritingHeader
        title={editor.title}
        modelId={projectState.project.modelId}
        models={editor.models}
        onTitle={(value) => editor.setTitle(value)}
        onTitleCommit={editor.saveTitle}
        onBack={state.closeProject}
        onModel={(value) => void state.updateProject({ modelId: value })}
        onOpenBible={() => setBibleOpen(true)}
        onOpenState={() => setStateOpen(true)}
        onOpenHistory={() => setHistoryOpen(true)}
        onOpenGuided={() => setGuidedOpen(true)}
        onOpenStyle={() => setStyleOpen(true)}
        onOpenInterview={() => setInterviewOpen(true)}
      />
      <ModeReloadBar mode="writing" modelId={projectState.project.modelId} />
      {projectState.changed ? (
        <StatusBar role="alert" aria-label={t('llm.外部改动提示')}>
          <span>
            {t('llm.检测到外部改动：{{p0}}，以上显示的是磁盘上的最新内容。', {
              p0: changedLabels.join(', '),
            })}
          </span>
        </StatusBar>
      ) : null}
      <Body>
        <Side>
          <WritingOutlinePanel
            outline={outline}
            selectedSceneId={state.selectedSceneId}
            saving={editor.saving}
            onSelectScene={(id) => state.selectScene(id)}
            onChapterTitle={(chapterId, title) =>
              editor.setOutline({
                ...outline,
                chapters: outline.chapters.map((item) =>
                  item.id === chapterId ? { ...item, title } : item,
                ),
              })
            }
            onMoveChapter={editor.moveChapter}
            onDeleteChapter={editor.deleteChapter}
            onMoveScene={editor.moveScene}
            onDeleteScene={editor.deleteScene}
            onAddScene={editor.addScene}
            onAddChapter={editor.addChapter}
            onSaveOutline={() => void editor.saveOutline()}
          />
        </Side>
        <Main>
          {editor.current ? (
            <>
              <WritingSceneBar
                title={editor.current.scene.title}
                statusLabel={editor.statusLabel}
                wordCount={editor.text.length}
                saving={editor.saving}
                onSaveText={() => void editor.saveText()}
              />
              <label><Switch size="small" checked={webSearch} onChange={setWebSearch} /> {t('llm.联网检索资料辅助写作')}</label>
              <WritingToolbar
                running={editor.running}
                checking={editor.checking}
                aborting={editor.aborting}
                onWrite={(kind) => void state.startWrite(kind, webSearch)}
                onCheck={() => void editor.runCheck()}
                onAbort={() => void editor.abortJob()}
              />
              <WritingResultPanel
                job={state.job}
                message={message}
                error={state.error}
                applying={editor.applying}
                applyingText={editor.applyingText}
                onApplySummary={() => void editor.applySummary()}
                onApplyResult={(mode) => void editor.applyResult(mode)}
                onClearJob={state.clearJob}
              />
              <WritingProseArea text={editor.text} onChange={(value) => editor.setText(value)} />
            </>
          ) : (
            <EmptyHint>{t('llm.在左侧选择或添加一个场景。')}</EmptyHint>
          )}
        </Main>
        <WritingSidePanel
          chapter={editor.current?.chapter ?? null}
          scene={editor.current?.scene ?? null}
          outline={outline}
          sceneId={state.selectedSceneId}
          checkResult={editor.checkResult}
          stateFacts={projectState.state ?? []}
          bible={projectState.bible ?? []}
          wordCount={editor.text.length}
          checking={editor.checking}
          promptPreview={editor.promptPreview}
          triggered={editor.triggered}
          textHash={editor.textHash}
          onPatchScene={editor.patchScene}
          onPatchChapter={editor.patchChapter}
          onRunCheck={() => void editor.runCheck()}
          onDismissFinding={(index) => void editor.dismissFinding(index)}
          onOpenState={() => setStateOpen(true)}
          onOpenBible={() => setBibleOpen(true)}
          onOpenGuided={() => setGuidedOpen(true)}
          onOpenStyle={() => setStyleOpen(true)}
          onOpenInterview={() => setInterviewOpen(true)}
          onOpenHistory={() => setHistoryOpen(true)}
          onOpenExport={() => setExportOpen(true)}
        />
      </Body>
      <StatusBar role="status" aria-label={t('llm.写作状态栏')}>
        <span>{t('llm.本场景 {{p0}} 字', { p0: editor.stats.scene.toLocaleString('en-US') })}</span>
        <span>{t('llm.本章 {{p0}} 字', { p0: editor.stats.chapter.toLocaleString('en-US') })}</span>
        <span>{t('llm.全书 {{p0}} 字', { p0: editor.stats.book.toLocaleString('en-US') })}</span>
        <StatusSpacer />
        <span>{editor.saving ? t('llm.保存中…') : message ? message : t('llm.已保存')}</span>
      </StatusBar>
      <WritingBibleDialog
        open={bibleOpen}
        onClose={() => setBibleOpen(false)}
        projectId={projectState.project.id}
        bible={projectState.bible ?? []}
        onChanged={() => {
          void state.refreshProject();
        }}
      />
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
      <WritingHistoryDialog
        open={historyOpen}
        onClose={() => setHistoryOpen(false)}
        projectId={projectState.project.id}
        sceneId={state.selectedSceneId}
        onRestored={onRestored}
      />
      <WritingGuidedDialog
        open={guidedOpen}
        onClose={() => setGuidedOpen(false)}
        projectId={projectState.project.id}
        state={projectState}
        saveOutline={state.saveOutline}
        selectScene={state.selectScene}
        refreshProject={state.refreshProject}
      />
      <WritingStyleDialog
        open={styleOpen}
        onClose={() => setStyleOpen(false)}
        projectId={projectState.project.id}
        style={projectState.style ?? ''}
        onSaved={() => {
          void state.refreshProject();
        }}
      />
      <WritingInterviewDialog
        open={interviewOpen}
        onClose={() => setInterviewOpen(false)}
        projectId={projectState.project.id}
        bible={projectState.bible ?? []}
      />
      <WritingExportDialog
        open={exportOpen}
        onClose={() => setExportOpen(false)}
        projectId={projectState.project.id}
      />
    </Wrap>
  );
}
