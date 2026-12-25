/**
 * Writing 编辑器标题栏：项目名、模型选择与各区入口图标按钮。
 */
import type { ReactElement } from 'react';
import { Button, Select } from 'antd';
import {
  ArrowLeftOutlined,
  BgColorsOutlined,
  BookOutlined,
  CompassOutlined,
  DatabaseOutlined,
  HistoryOutlined,
  MessageOutlined,
} from '@ant-design/icons';
import { Header, HeaderSpacer, TitleInput } from './writingEditorStyled';
import { useLocalLlmT } from '../../i18n/useLocalLlmT';

// 标题栏属性
interface WritingHeaderProps {
  title: string;
  modelId: string | null;
  models: { id: string; name: string; loaded: boolean }[];
  onTitle: (title: string) => void;
  onTitleCommit: () => void;
  onBack: () => void;
  onModel: (modelId: string | null) => void;
  onOpenBible: () => void;
  onOpenState: () => void;
  onOpenHistory: () => void;
  onOpenGuided: () => void;
  onOpenStyle: () => void;
  onOpenInterview: () => void;
}

// 编辑器标题栏
export function WritingHeader(props: WritingHeaderProps): ReactElement {
  // 翻译函数
  const t = useLocalLlmT();
  return (
    <Header>
      <Button
        type="text"
        shape="circle"
        size="small"
        icon={<ArrowLeftOutlined />}
        title={t('llm.返回项目列表')}
        aria-label={t('llm.返回项目列表')}
        onClick={props.onBack}
      />
      <TitleInput
        size="small"
        value={props.title}
        aria-label={t('llm.项目标题')}
        onChange={(event) => props.onTitle(event.target.value)}
        onBlur={props.onTitleCommit}
        onPressEnter={props.onTitleCommit}
      />
      <Select
        size="small"
        value={props.modelId ?? ''}
        options={[
          { value: '', label: t('llm.使用当前已加载的模型') },
          ...props.models.map((item) => ({
            value: item.id,
            label: item.loaded ? t('llm.{{p0}}（已加载）', { p0: item.name }) : item.name,
          })),
        ]}
        onChange={(value: string) => props.onModel(value || null)}
      />
      <HeaderSpacer />
      <Button
        type="text"
        shape="circle"
        size="small"
        icon={<BookOutlined />}
        title={t('llm.设定集')}
        aria-label={t('llm.设定集')}
        onClick={props.onOpenBible}
      />
      <Button
        type="text"
        shape="circle"
        size="small"
        icon={<DatabaseOutlined />}
        title={t('llm.状态追踪')}
        aria-label={t('llm.状态追踪')}
        onClick={props.onOpenState}
      />
      <Button
        type="text"
        shape="circle"
        size="small"
        icon={<HistoryOutlined />}
        title={t('llm.历史版本')}
        aria-label={t('llm.历史版本')}
        onClick={props.onOpenHistory}
      />
      <Button
        type="text"
        shape="circle"
        size="small"
        icon={<CompassOutlined />}
        title={t('llm.写作向导')}
        aria-label={t('llm.写作向导')}
        onClick={props.onOpenGuided}
      />
      <Button
        type="text"
        shape="circle"
        size="small"
        icon={<BgColorsOutlined />}
        title={t('llm.风格说明')}
        aria-label={t('llm.风格说明')}
        onClick={props.onOpenStyle}
      />
      <Button
        type="text"
        shape="circle"
        size="small"
        icon={<MessageOutlined />}
        title={t('llm.角色访谈')}
        aria-label={t('llm.角色访谈')}
        onClick={props.onOpenInterview}
      />
    </Header>
  );
}
