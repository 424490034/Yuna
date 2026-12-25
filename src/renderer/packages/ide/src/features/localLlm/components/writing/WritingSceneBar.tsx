/**
 * Writing 编辑器的场景标题栏：当前场景、状态、字数与保存正文。
 */
import type { ReactElement } from 'react';
import { Button } from 'antd';
import { SaveOutlined } from '@ant-design/icons';
import { Chip, SceneBar, SceneHeading, SceneMeta, SceneName } from './writingEditorStyled';
import { useLocalLlmT } from '../../i18n/useLocalLlmT';

// 场景栏属性
interface WritingSceneBarProps {
  title: string;
  statusLabel: string;
  wordCount: number;
  saving: boolean;
  onSaveText: () => void;
}

// 场景标题栏
export function WritingSceneBar(props: WritingSceneBarProps): ReactElement {
  // 翻译函数
  const t = useLocalLlmT();
  return (
    <SceneBar>
      <SceneHeading>
        <SceneName>{props.title || t('llm.未命名场景')}</SceneName>
        <Chip>{props.statusLabel}</Chip>
      </SceneHeading>
      <SceneMeta>
        <span>{t('llm.{{p0}} 字', { p0: props.wordCount })}</span>
        <Button
          type="primary"
          size="small"
          icon={<SaveOutlined />}
          loading={props.saving}
          disabled={props.saving}
          onClick={props.onSaveText}
        >
          {t('llm.保存正文')}
        </Button>
      </SceneMeta>
    </SceneBar>
  );
}
