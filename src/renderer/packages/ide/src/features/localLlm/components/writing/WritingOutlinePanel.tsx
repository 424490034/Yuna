/**
 * Writing 编辑器的章节 / 场景大纲面板：编辑标题、排序、删除与保存。
 */
import type { ReactElement } from 'react';
import { Button, Input, Popconfirm } from 'antd';
import {
  ArrowDownOutlined,
  ArrowUpOutlined,
  DeleteOutlined,
  PlusOutlined,
  SaveOutlined,
} from '@ant-design/icons';
import type { WritingOutline } from '../../../../../../../../shared/localLlm/writing';
import {
  ChapterCard,
  ChapterHead,
  SceneButton,
  SceneRow,
} from './writingEditorStyled';
import { useLocalLlmT } from '../../i18n/useLocalLlmT';

// 大纲面板属性
interface WritingOutlinePanelProps {
  outline: WritingOutline;
  selectedSceneId: string | null;
  saving: boolean;
  onSelectScene: (sceneId: string) => void;
  onChapterTitle: (chapterId: string, title: string) => void;
  onMoveChapter: (chapterId: string, delta: -1 | 1) => void;
  onDeleteChapter: (chapterId: string) => void;
  onMoveScene: (chapterId: string, sceneId: string, delta: -1 | 1) => void;
  onDeleteScene: (chapterId: string, sceneId: string) => void;
  onAddScene: (chapterId: string) => void;
  onAddChapter: () => void;
  onSaveOutline: () => void;
}

// 大纲面板
export function WritingOutlinePanel(props: WritingOutlinePanelProps): ReactElement {
  // 翻译函数
  const t = useLocalLlmT();
  const { outline } = props;
  return (
    <>
      {outline.chapters.map((chapter) => (
        <ChapterCard key={chapter.id}>
          <ChapterHead>
            <Input
              size="small"
              value={chapter.title}
              onChange={(event) => props.onChapterTitle(chapter.id, event.target.value)}
            />
            <Button
              type="text"
              shape="circle"
              size="small"
              icon={<ArrowUpOutlined />}
              title={t('llm.上移章节')}
              aria-label={t('llm.上移章节 {{p0}}', { p0: chapter.title || '' })}
              disabled={outline.chapters[0]?.id === chapter.id}
              onClick={() => props.onMoveChapter(chapter.id, -1)}
            />
            <Button
              type="text"
              shape="circle"
              size="small"
              icon={<ArrowDownOutlined />}
              title={t('llm.下移章节')}
              aria-label={t('llm.下移章节 {{p0}}', { p0: chapter.title || '' })}
              disabled={outline.chapters[outline.chapters.length - 1]?.id === chapter.id}
              onClick={() => props.onMoveChapter(chapter.id, 1)}
            />
            <Popconfirm
              title={t('llm.删除这一章？')}
              description={t('llm.章节里的场景会一起从大纲中移除。')}
              okText={t('llm.删除')}
              cancelText={t('llm.取消')}
              onConfirm={() => props.onDeleteChapter(chapter.id)}
            >
              <Button
                type="text"
                shape="circle"
                size="small"
                icon={<DeleteOutlined />}
                title={t('llm.删除章节')}
                aria-label={t('llm.删除章节 {{p0}}', { p0: chapter.title || '' })}
              />
            </Popconfirm>
          </ChapterHead>
          {chapter.scenes.map((scene, sceneIndex) => (
            <SceneRow key={scene.id}>
              <SceneButton
                type="button"
                $active={scene.id === props.selectedSceneId}
                onClick={() => props.onSelectScene(scene.id)}
              >
                {scene.title || t('llm.未命名场景')}
              </SceneButton>
              <Button
                type="text"
                shape="circle"
                size="small"
                icon={<ArrowUpOutlined />}
                title={t('llm.上移场景')}
                aria-label={t('llm.上移场景 {{p0}}', { p0: scene.title || '' })}
                disabled={outline.chapters[0]?.id === chapter.id && sceneIndex === 0}
                onClick={() => props.onMoveScene(chapter.id, scene.id, -1)}
              />
              <Button
                type="text"
                shape="circle"
                size="small"
                icon={<ArrowDownOutlined />}
                title={t('llm.下移场景')}
                aria-label={t('llm.下移场景 {{p0}}', { p0: scene.title || '' })}
                disabled={
                  outline.chapters[outline.chapters.length - 1]?.id === chapter.id &&
                  sceneIndex === chapter.scenes.length - 1
                }
                onClick={() => props.onMoveScene(chapter.id, scene.id, 1)}
              />
              <Popconfirm
                title={t('llm.删除这个场景？')}
                description={t('llm.场景正文文件会保留，但不再出现在大纲中。')}
                okText={t('llm.删除')}
                cancelText={t('llm.取消')}
                onConfirm={() => props.onDeleteScene(chapter.id, scene.id)}
              >
                <Button
                  type="text"
                  shape="circle"
                  size="small"
                  icon={<DeleteOutlined />}
                  title={t('llm.删除场景')}
                  aria-label={t('llm.删除场景 {{p0}}', { p0: scene.title || '' })}
                />
              </Popconfirm>
            </SceneRow>
          ))}
          <Button
            size="small"
            type="text"
            icon={<PlusOutlined />}
            onClick={() => props.onAddScene(chapter.id)}
          >
            {t('llm.添加场景')}
          </Button>
        </ChapterCard>
      ))}
      <Button size="small" icon={<PlusOutlined />} onClick={props.onAddChapter}>
        {t('llm.添加章节')}
      </Button>
      <Button
        size="small"
        icon={<SaveOutlined />}
        loading={props.saving}
        disabled={props.saving}
        onClick={props.onSaveOutline}
      >
        {t('llm.保存大纲')}
      </Button>
    </>
  );
}
