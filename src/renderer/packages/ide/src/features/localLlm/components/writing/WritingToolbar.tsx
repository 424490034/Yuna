/**
 * Writing 编辑器的写作动作工具条：起草、成稿、续写、改写、总结与停止。
 */
import type { ReactElement } from 'react';
import { Button } from 'antd';
import {
  CompressOutlined,
  EditOutlined,
  ExpandOutlined,
  FileTextOutlined,
  MessageOutlined,
  PlayCircleOutlined,
  ReadOutlined,
  SafetyCertificateOutlined,
  StopOutlined,
  ThunderboltOutlined,
} from '@ant-design/icons';
import type { WritingJobKind } from '../../../../../../../../shared/localLlm/writing';
import { Toolbar, ToolDivider, ToolGroup } from './writingEditorStyled';
import { useLocalLlmT } from '../../i18n/useLocalLlmT';

// 工具条属性
interface WritingToolbarProps {
  running: boolean;
  checking: boolean;
  aborting: boolean;
  onWrite: (kind: WritingJobKind) => void;
  onCheck: () => void;
  onAbort: () => void;
}

// 写作动作工具条
export function WritingToolbar(props: WritingToolbarProps): ReactElement {
  // 翻译函数
  const t = useLocalLlmT();
  const { running } = props;
  return (
    <Toolbar role="toolbar" aria-label={t('llm.写作动作')}>
      <ToolGroup role="group" aria-label={t('llm.写作')}>
        <Button
          size="small"
          icon={<EditOutlined />}
          loading={running}
          disabled={running}
          onClick={() => props.onWrite('draft')}
        >
          {t('llm.起草')}
        </Button>
        <Button
          size="small"
          icon={<ThunderboltOutlined />}
          loading={running}
          disabled={running}
          title={t('llm.先计划后成稿，两次模型调用')}
          aria-label={t('llm.一键成稿')}
          onClick={() => props.onWrite('scene')}
        >
          {t('llm.一键成稿')}
        </Button>
        <Button
          size="small"
          icon={<PlayCircleOutlined />}
          disabled={running}
          onClick={() => props.onWrite('continue')}
        >
          {t('llm.续写')}
        </Button>
        <Button
          size="small"
          icon={<MessageOutlined />}
          disabled={running}
          onClick={() => props.onWrite('dialogue')}
        >
          {t('llm.对话')}
        </Button>
      </ToolGroup>
      <ToolDivider />
      <ToolGroup role="group" aria-label={t('llm.改写')}>
        <Button size="small" icon={<EditOutlined />} disabled={running} onClick={() => props.onWrite('rewrite')}>
          {t('llm.改写')}
        </Button>
        <Button size="small" icon={<ExpandOutlined />} disabled={running} onClick={() => props.onWrite('expand')}>
          {t('llm.扩写')}
        </Button>
        <Button size="small" icon={<CompressOutlined />} disabled={running} onClick={() => props.onWrite('condense')}>
          {t('llm.压缩')}
        </Button>
      </ToolGroup>
      <ToolDivider />
      <ToolGroup role="group" aria-label={t('llm.总结')}>
        <Button
          size="small"
          icon={<FileTextOutlined />}
          disabled={running}
          onClick={() => props.onWrite('summarizeScene')}
        >
          {t('llm.总结场景')}
        </Button>
        <Button
          size="small"
          icon={<ReadOutlined />}
          disabled={running}
          onClick={() => props.onWrite('summarizeChapter')}
        >
          {t('llm.总结章节')}
        </Button>
      </ToolGroup>
      <ToolDivider />
      <Button
        size="small"
        icon={<SafetyCertificateOutlined />}
        loading={props.checking}
        disabled={props.checking || running}
        onClick={props.onCheck}
      >
        {t('llm.检查连续性')}
      </Button>
      {running ? (
        <Button
          size="small"
          danger
          icon={<StopOutlined />}
          title={t('llm.停止当前生成')}
          aria-label={t('llm.停止生成')}
          disabled={props.aborting}
          onClick={props.onAbort}
        >
          {t('llm.停止')}
        </Button>
      ) : null}
    </Toolbar>
  );
}
