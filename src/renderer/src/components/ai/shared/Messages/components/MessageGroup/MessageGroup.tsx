// info MessageGroup — 多模型并排对比布局组件
// info 将同一 siblingsGroupId 的多条助理消息分组展示
// info 支持 fold（折叠只显示选中）/ vertical（纵向堆叠）/ horizontal（横向并排）/ grid（网格）四种布局

import React, { memo, useCallback, useMemo } from 'react';
import { Popover } from 'antd';
import { SettingOutlined } from '@ant-design/icons';
import {
  getEffectiveMultiModelMessageStyle,
  isAssistantMultiModelGroup,
  MultiModelMessageStyle,
} from './messageGroupLayout';
import { MessageGroupSettings } from './MessageGroupSettings';
import type { MessageGroupProps } from './MessageGroup.types';
import type { YuanUIMessage } from '../../../types/message';
import * as S from './MessageGroup.styles';

/**
 * MessageGroup — 多模型并排对比布局组件。
 * 使用 React.memo 优化，仅 messages 引用或 layout 变化时重渲染。
 */
export const MessageGroup: React.FC<MessageGroupProps> = memo(
  ({
    messages,
    layout,
    activeMessageId,
    onSelectMessage,
    gridColumns = 2,
    isStreaming: _isStreaming,
    isMultiSelectMode = false,
    renderMessage,
  }) => {
    // info 计算有效布局（单条消息强制 fold）
    const effectiveLayout = useMemo(
      () => getEffectiveMultiModelMessageStyle(messages, layout),
      [messages, layout],
    );

    // info 多选模式下不使用多模型组布局，直接纵向堆叠
    const isGrouped =
      !isMultiSelectMode && isAssistantMultiModelGroup(messages);

    // info 布局切换处理
    const [currentLayout, setCurrentLayout] =
      React.useState<MultiModelMessageStyle>(effectiveLayout);
    const [currentGridColumns, setCurrentGridColumns] =
      React.useState(gridColumns);

    // info 同步外部 layout 变化
    React.useEffect(() => {
      setCurrentLayout(effectiveLayout);
    }, [effectiveLayout]);

    // info 确定当前显示的消息（在所有分支前声明 hooks）
    const activeMessage = useMemo(
      () =>
        messages.find((m: YuanUIMessage) => m.id === activeMessageId) ||
        messages[messages.length - 1],
      [messages, activeMessageId],
    );

    // info 处理布局切换
    const handleLayoutChange = useCallback(
      (newLayout: MultiModelMessageStyle) => {
        setCurrentLayout(newLayout);
      },
      [],
    );

    // info 处理网格列数变更
    const handleGridColumnsChange = useCallback((columns: number) => {
      setCurrentGridColumns(columns);
    }, []);

    // info 设置弹窗内容
    const settingsPopover = useMemo(
      () => (
        <MessageGroupSettings
          gridColumns={currentGridColumns}
          onGridColumnsChange={handleGridColumnsChange}
          layout={currentLayout}
          onLayoutChange={handleLayoutChange}
        />
      ),
      [
        currentGridColumns,
        currentLayout,
        handleGridColumnsChange,
        handleLayoutChange,
      ],
    );

    // info 非多模型组情况：单条消息直接渲染
    if (!isGrouped) {
      return (
        <>
          {messages.map((msg: YuanUIMessage) => (
            <React.Fragment key={msg.id}>
              {renderMessage(msg, true)}
            </React.Fragment>
          ))}
        </>
      );
    }

    return (
      <S.GroupContainer $layout={currentLayout}>
        {/* 模型选择工具栏 */}
        <S.ModelToolbar>
          <S.ModelButtonGroup>
            {messages.map((msg: YuanUIMessage) => (
              <S.ModelButton
                key={msg.id}
                $active={msg.id === (activeMessageId || activeMessage?.id)}
                onClick={() => onSelectMessage(msg.id)}
                title={
                  msg.metadata?.modelId || `模型 ${messages.indexOf(msg) + 1}`
                }
              >
                {msg.metadata?.modelId
                  ? msg.metadata.modelId.split('/').pop() ||
                    msg.metadata.modelId
                  : `模型 ${messages.indexOf(msg) + 1}`}
              </S.ModelButton>
            ))}
          </S.ModelButtonGroup>

          {/* 布局设置按钮 */}
          <Popover
            content={settingsPopover}
            trigger="click"
            placement="bottomRight"
            getPopupContainer={(trigger) =>
              trigger.parentElement || document.body
            }
          >
            <S.SettingsButton title="布局设置">
              <SettingOutlined style={{ fontSize: 14 }} />
            </S.SettingsButton>
          </Popover>
        </S.ModelToolbar>

        {/* 消息内容区域 */}
        {currentLayout === 'fold' ? (
          /* 折叠模式：只显示选中的消息 */
          <div key={activeMessage?.id}>
            {activeMessage && renderMessage(activeMessage, true)}
          </div>
        ) : (
          /* 非折叠模式：按布局显示所有消息 */
          <S.MessagesContainer
            $layout={currentLayout}
            $gridColumns={currentGridColumns}
          >
            {messages.map((msg: YuanUIMessage) => (
              <div key={msg.id}>
                {renderMessage(
                  msg,
                  msg.id === (activeMessageId || activeMessage?.id),
                )}
              </div>
            ))}
          </S.MessagesContainer>
        )}
      </S.GroupContainer>
    );
  },
);

MessageGroup.displayName = 'MessageGroup';

export type { MultiModelMessageStyle } from './messageGroupLayout';
