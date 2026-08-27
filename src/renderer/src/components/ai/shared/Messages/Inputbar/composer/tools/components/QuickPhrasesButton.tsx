// info 快捷短语按钮 — 注册快捷短语选择启动器，点击后打开快捷短语选择面板

import React, { useCallback, useEffect, useState } from 'react';
import { Spin } from 'antd';
import { ThunderboltOutlined } from '@ant-design/icons';
import styled from 'styled-components';
import { Modal } from '../../../../../../../../components/Modal';
import { FontSize } from '../../../../../../../../styles/FontSize';
import { FontWeight } from '../../../../../../../../styles/FontWeight';
import { QUICK_PHRASES_TOOLBAR_MANIFEST } from '../../toolRuntime/toolbarManifests';
// info 局部主题上下文（获取主题类名，供弹层 Portal 携带以解析 CSS 变量）
import { useAiSharedThemeContext } from '../../../../../providers/AiSharedThemeProvider';
import type { ToolLauncherApi } from '../../toolRuntime/types';
import { usePrompts } from '../../adapter/usePrompts';
import type { QuickPhraseItem } from '../../adapter/usePrompts';

// info 快捷短语按钮 Props
interface QuickPhrasesButtonProps {
  // info 启动器 API
  launcher: ToolLauncherApi;
  // info 设置输入值
  setInputValue: React.Dispatch<React.SetStateAction<string>>;
}

// info 快捷短语工具运行时组件（Headless）
// info 渲染弹窗本体，通过 useEffect 注册启动器
export const QuickPhrasesToolRuntime: React.FC<QuickPhrasesButtonProps> = (props) => {
  const { launcher, setInputValue } = props;

  // info 快捷短语选择弹窗可见性
  const [pickerVisible, setPickerVisible] = useState(false);

  // info 短语数据源
  const { phrases, isLoading } = usePrompts();

  // info 插入文本到输入框
  const insertText = useCallback(
    (text: string) => {
      setInputValue((prevValue) => `${prevValue}${text}`);
    },
    [setInputValue],
  );

  // info 处理短语选择：插入内容并关闭弹窗
  const handlePhraseSelect = useCallback(
    (phrase: QuickPhraseItem) => {
      insertText(phrase.content);
      setPickerVisible(false);
    },
    [insertText],
  );

  // info 打开快捷短语选择面板
  const openQuickPhrasePanel = useCallback(() => {
    setPickerVisible(true);
  }, []);

  // info 注册启动器
  useEffect(() => {
    const disposeLauncher = launcher.registerLaunchers([
      {
        ...QUICK_PHRASES_TOOLBAR_MANIFEST.toolbar,
        sources: ['popover'] as const,
        label: '提示词',
        description: '',
        action: ({ inputAdapter }) => {
          openQuickPhrasePanel();
          // info 恢复输入焦点
          window.requestAnimationFrame(() => inputAdapter?.focus?.());
        },
      },
    ]);

    return () => {
      disposeLauncher();
    };
  }, [launcher, openQuickPhrasePanel]);

  return (
    <QuickPhrasePickerModal
      visible={pickerVisible}
      phrases={phrases}
      loading={isLoading}
      onSelect={handlePhraseSelect}
      onClose={() => setPickerVisible(false)}
    />
  );
};

// info 快捷短语选择 Modal Props
interface QuickPhrasePickerModalProps {
  // info 是否可见
  visible: boolean;
  // info 短语列表
  phrases: QuickPhraseItem[];
  // info 加载中
  loading?: boolean;
  // info 选择回调
  onSelect: (phrase: QuickPhraseItem) => void;
  // info 关闭回调
  onClose: () => void;
}

// info 快捷短语选择弹窗（基于项目统一 Modal 封装，挂载到窗口容器内并自适应高度）
const QuickPhrasePickerModal: React.FC<QuickPhrasePickerModalProps> = ({
  visible,
  phrases,
  loading = false,
  onSelect,
  onClose,
}) => {
  // info 主题类名（弹层挂载到 body 时携带，保证 CSS 变量可解析）
  const { themeClassName } = useAiSharedThemeContext();

  // info 选中某条短语并回写外部
  const handleSelect = useCallback(
    (phrase: QuickPhraseItem) => {
      onSelect(phrase);
    },
    [onSelect],
  );

  return (
    <Modal
      title="选择快捷短语"
      open={visible}
      onCancel={onClose}
      footer={null}
      width={420}
      rootClassName={themeClassName}
    >
      {loading ? (
        <LoadingWrapper>
          <Spin />
        </LoadingWrapper>
      ) : phrases.length === 0 ? (
        <EmptyText>暂无快捷短语</EmptyText>
      ) : (
        <PhraseListWrapper>
          {phrases.map((phrase) => (
            <PhraseItemRow key={phrase.id} onClick={() => handleSelect(phrase)}>
              <ThunderboltIcon />
              <PhraseTextBlock>
                <PhraseTitle>{phrase.title}</PhraseTitle>
                <PhraseContent>{phrase.content}</PhraseContent>
              </PhraseTextBlock>
            </PhraseItemRow>
          ))}
        </PhraseListWrapper>
      )}
    </Modal>
  );
};

// info 加载态容器
const LoadingWrapper = styled.div`
  width: 100%;

  display: flex;
  justify-content: center;
  padding: 24px 0;
`;

// info 空态提示文案
const EmptyText = styled.div`
  width: 100%;

  color: var(--text-tertiary, #999);
  text-align: center;
  padding: 24px 0;
`;

// info 短语列表滚动容器
const PhraseListWrapper = styled.div`
  width: 100%;
  max-height: 320px;
  overflow-y: auto;
`;

// info 短语条目行
const PhraseItemRow = styled.div`
  display: flex;
  gap: 8px;
  align-items: center;

  margin-bottom: 4px;
  padding: 8px 12px;
  border-radius: 6px;

  cursor: pointer;

  color: var(--text-primary, #1a1a1a);
  transition: background-color 0.2s ease;

  &:hover {
    background-color: var(--hover-bg, rgba(0, 0, 0, 0.06));
  }
`;

// info 短语图标
const ThunderboltIcon = styled(ThunderboltOutlined)`
  color: var(--text-tertiary, #999);
  font-size: ${FontSize.Medium};
`;

// info 短语文本块
const PhraseTextBlock = styled.div`
  min-width: 0;

  flex: 1;
`;

// info 短语标题
const PhraseTitle = styled.div`
  color: var(--text-primary, #1a1a1a);

  font-size: ${FontSize.Medium};
  font-weight: ${FontWeight.Medium};
  line-height: 20px;
`;

// info 短语内容预览（单行截断）
const PhraseContent = styled.div`
  color: var(--text-tertiary, #999);

  font-size: ${FontSize.Small};
  line-height: 18px;

  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
`;
