// info 快捷短语按钮 — 注册快捷短语选择启动器，点击后打开快捷短语选择面板
// info 基于 Cherry Studio QuickPhrasesButton 设计迁移，适配 yuan-platform 技术栈

import React, { useCallback, useEffect, useMemo } from 'react';
import { ThunderboltOutlined } from '@ant-design/icons';
import { useTranslation } from 'react-i18next';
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

// info 快捷短语选择面板 Props
interface QuickPhrasePickerProps {
  // info 短语列表
  phrases: QuickPhraseItem[];
  // info 选择回调
  onSelect: (phrase: QuickPhraseItem) => void;
  // info 关闭回调
  onClose: () => void;
}

// info 快捷短语选择面板组件（TODO: 后续实现完整的 Modal/Dropdown 选择器 UI）
// info eslint-disable-next-line @typescript-eslint/no-unused-vars
const _QuickPhrasePicker: React.FC<QuickPhrasePickerProps> = ({
  phrases,
  onSelect,
  onClose,
}) => {
  // info 处理短语选择
  const handleSelect = useCallback(
    (phrase: QuickPhraseItem) => {
      onSelect(phrase);
      onClose();
    },
    [onSelect, onClose],
  );

  return (
    <div>
      {/* TODO: 实现完整的快捷短语选择器 Modal UI，包含搜索、管理、新增等功能 */}
      <div
        style={{
          padding: '12px',
          minWidth: '220px',
          maxHeight: '320px',
          overflowY: 'auto',
        }}
      >
        {phrases.length === 0 ? (
          <div style={{ color: '#999', textAlign: 'center' }}>
            {/* TODO: i18n 翻译 */}
            暂无快捷短语
          </div>
        ) : (
          phrases.map((phrase) => (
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
                    maxWidth: '200px',
                  }}
                >
                  {phrase.content}
                </div>
              </div>
            </div>
          ))
        )}
      </div>
      {/* TODO: 添加管理和新增短语的入口按钮 */}
      <div style={{ padding: '8px 12px', borderTop: '1px solid #eee', display: 'flex', gap: '8px' }}>
        <button
          onClick={onClose}
          style={{
            cursor: 'pointer',
            padding: '4px 12px',
            border: '1px solid #ddd',
            borderRadius: '4px',
            background: 'transparent',
            marginLeft: 'auto',
          }}
        >
          {/* TODO: i18n 翻译 */}
          关闭
        </button>
      </div>
    </div>
  );
};

// info 快捷短语工具运行时组件（Headless）
// info 渲染 null，仅通过 useEffect 注册启动器
export const QuickPhrasesToolRuntime: React.FC<QuickPhrasesButtonProps> = (props) => {
  const { launcher, setInputValue } = props;
  const { t } = useTranslation();

  // info TODO: 从后端获取快捷短语列表
  // info 当前使用空列表，后续与 useQuery('/prompts') 集成
  const phrases = useMemo<QuickPhraseItem[]>(() => {
    return [];
  }, []);

  // info TODO: 是否正在加载短语
  const isLoading = false;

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
    },
    [insertText],
  );

  // info 打开快捷短语选择面板
  const openQuickPhrasePanel = useCallback(() => {
    // info TODO: 使用 Modal 或 Dropdown 打开快捷短语选择器
    // info 当前为占位实现，后续集成 QuickPanel 或 antd Modal
    const container = document.createElement('div');
    container.style.cssText =
      'position:fixed;top:50%;left:50%;transform:translate(-50%,-50%);z-index:10000;background:#fff;border-radius:12px;box-shadow:0 8px 32px rgba(0,0,0,0.12);';
    container.id = 'quick-phrase-picker-temp';
    document.body.appendChild(container);

    const renderContent = () => {
      if (isLoading) {
        return '<div style="padding:12px;color:#999;text-align:center;">加载中...</div>';
      }
      if (phrases.length === 0) {
        return '<div style="padding:12px;color:#999;text-align:center;">暂无快捷短语</div>';
      }
      return phrases
        .map(
          (phrase) =>
            `<div class="qp-item" data-id="${phrase.id}" style="padding:8px 12px;cursor:pointer;display:flex;align-items:center;gap:8px;border-radius:6px;margin-bottom:4px;transition:background-color 0.2s;"><div><div style="font-size:14px;font-weight:500;">${phrase.title}</div><div style="font-size:12px;color:#999;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:200px;">${phrase.content}</div></div></div>`,
        )
        .join('');
    };

    container.innerHTML = `
      <div style="padding:12px;min-width:220px;max-height:320px;overflow-y:auto;">
        ${renderContent()}
      </div>
      <div style="padding:8px 12px;border-top:1px solid #eee;display:flex;gap:8px;">
        <button class="qp-close-btn" style="cursor:pointer;padding:4px 12px;border:1px solid #ddd;border-radius:4px;background:transparent;margin-left:auto;">关闭</button>
      </div>
    `;

    // info 绑定事件
    const closeBtn = container.querySelector('.qp-close-btn');
    if (closeBtn) {
      closeBtn.addEventListener('click', () => {
        const el = document.getElementById('quick-phrase-picker-temp');
        if (el) el.remove();
      });
    }

    // info 绑定短语选择事件
    const phraseItems = container.querySelectorAll('.qp-item');
    phraseItems.forEach((item) => {
      item.addEventListener('click', () => {
        const phraseId = item.getAttribute('data-id');
        const phrase = phrases.find((p) => p.id === phraseId);
        if (phrase) {
          handlePhraseSelect(phrase);
        }
        const el = document.getElementById('quick-phrase-picker-temp');
        if (el) el.remove();
      });
      item.addEventListener('mouseenter', () => {
        (item as HTMLElement).style.backgroundColor = 'rgba(44, 104, 255, 0.06)';
      });
      item.addEventListener('mouseleave', () => {
        (item as HTMLElement).style.backgroundColor = 'transparent';
      });
    });
  }, [isLoading, phrases, handlePhraseSelect]);

  // info 注册启动器
  useEffect(() => {
    const disposeLauncher = launcher.registerLaunchers([
      {
        ...QUICK_PHRASES_TOOLBAR_MANIFEST.toolbar,
        sources: ['popover'] as const,
        label: t('settings.prompts.title'),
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
  }, [launcher, openQuickPhrasePanel, t]);

  return null;
};