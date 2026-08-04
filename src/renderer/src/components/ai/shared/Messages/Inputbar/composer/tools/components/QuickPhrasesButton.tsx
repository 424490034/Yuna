// info 快捷短语按钮 — 注册快捷短语选择启动器，点击后打开快捷短语选择面板
// info 参考 QuickPhrasesButton 适配

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ThunderboltOutlined } from '@ant-design/icons';
import { Modal } from 'antd';
import { QUICK_PHRASES_TOOLBAR_MANIFEST } from '../../toolRuntime/toolbarManifests';
import type { ToolLauncherApi } from '../../toolRuntime/types';

// info 快捷短语数据项
interface QuickPhraseItem {
  // info 短语唯一标识
  id: string;
  // info 短语标题
  title: string;
  // info 短语内容
  content: string;
}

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

  // info TODO: 从后端获取快捷短语列表
  // info 当前使用空列表，后续与 useQuery('/prompts') 集成
  const phrases = useMemo<QuickPhraseItem[]>(() => {
    return [];
  }, []);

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
  // info 选择回调
  onSelect: (phrase: QuickPhraseItem) => void;
  // info 关闭回调
  onClose: () => void;
}

const QuickPhrasePickerModal: React.FC<QuickPhrasePickerModalProps> = ({
  visible,
  phrases,
  onSelect,
  onClose,
}) => {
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
    >
      {phrases.length === 0 ? (
        <div style={{ color: '#999', textAlign: 'center', padding: '24px 0' }}>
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
              onMouseEnter={(e) => {
                (e.currentTarget as HTMLElement).style.backgroundColor = 'rgba(44, 104, 255, 0.06)';
              }}
              onMouseLeave={(e) => {
                (e.currentTarget as HTMLElement).style.backgroundColor = 'transparent';
              }}
            >
              <ThunderboltOutlined style={{ color: '#999', fontSize: '14px' }} />
              <div>
                <div style={{ fontSize: '14px', fontWeight: 500 }}>{phrase.title}</div>
                <div
                  style={{
                    fontSize: '12px',
                    color: '#999',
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