// info 快捷短语按钮 — 注册快捷短语选择启动器，点击后打开快捷短语选择面板
// info 参考 QuickPhrasesButton 适配

import React, { useCallback, useEffect, useState } from 'react';
import { Spin } from 'antd';
import { ThunderboltOutlined } from '@ant-design/icons';
import { Modal } from 'antd';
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
// info 渲染 null，仅通过 useEffect 注册启动器
export const QuickPhrasesToolRuntime: React.FC<QuickPhrasesButtonProps> = (props) => {
  const { launcher, setInputValue } = props;

  // info 快捷短语选择弹窗可见性
  const [pickerVisible, setPickerVisible] = useState(false);

  const { phrases, isLoading } = usePrompts();

  // info 插入文本到输入框
  const insertText = useCallback(
    (text: string) => {
      setInputValue((prevValue) => `${prevValue}${text}`);
    },
    [setInputValue],
  );

  // info 处理短语选择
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
    <>
      <QuickPhrasePickerModal
        visible={pickerVisible}
        phrases={phrases}
        loading={isLoading}
        onSelect={handlePhraseSelect}
        onClose={() => setPickerVisible(false)}
      />
    </>
  );
};

// info 快捷短语选择 Modal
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

const QuickPhrasePickerModal: React.FC<QuickPhrasePickerModalProps> = ({
  visible,
  phrases,
  loading = false,
  onSelect,
  onClose,
}) => {
  // info 主题类名（弹层挂载到 body 时携带，保证 CSS 变量可解析）
  const { themeClassName } = useAiSharedThemeContext();

  // info 短语项悬停 — 使用主题变量填充高亮背景
  const handleItemMouseEnter = useCallback((e: React.MouseEvent<HTMLDivElement>) => {
    (e.currentTarget as HTMLElement).style.backgroundColor = 'var(--primary-light)';
  }, []);

  // info 短语项离开悬停 — 恢复透明背景
  const handleItemMouseLeave = useCallback((e: React.MouseEvent<HTMLDivElement>) => {
    (e.currentTarget as HTMLElement).style.backgroundColor = 'transparent';
  }, []);

  // info 选择短语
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
        <div style={{ textAlign: 'center', padding: '24px 0' }}>
          <Spin />
        </div>
      ) : phrases.length === 0 ? (
        <div style={{ color: 'var(--text-tertiary)', textAlign: 'center', padding: '24px 0' }}>
          暂无快捷短语
        </div>
      ) : (
        <div style={{ maxHeight: 320, overflowY: 'auto' }}>
          {phrases.map((phrase) => (
            <div
              key={phrase.id}
              onClick={() => handleSelect(phrase)}
              style={{
                padding: '8px 12px',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
                borderRadius: '6px',
                marginBottom: '4px',
                transition: 'background-color 0.2s',
              }}
              onMouseEnter={handleItemMouseEnter}
              onMouseLeave={handleItemMouseLeave}
            >
              <ThunderboltOutlined style={{ color: 'var(--text-tertiary)', fontSize: '14px' }} />
              <div>
                <div style={{ fontSize: '14px', fontWeight: 500 }}>{phrase.title}</div>
                <div
                  style={{
                    fontSize: '12px',
                    color: 'var(--text-tertiary)',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                    maxWidth: '300px',
                  }}
                >
                  {phrase.content}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </Modal>
  );
};