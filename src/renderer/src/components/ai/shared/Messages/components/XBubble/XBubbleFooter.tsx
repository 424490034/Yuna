// info XBubble 底部组件 — Actions 操作按钮（复制/翻译/重新生成/编辑/删除 + 自定义操作项）
import React, { useMemo, useCallback } from 'react';
// Actions 操作栏组件
import { Actions } from '@ant-design/x';
// Actions 组件 Props 类型（用于派生 ActionType）
import type { ActionsProps } from '@ant-design/x';
// Ant Design 图标
import { CopyOutlined, DeleteOutlined, EditOutlined, ReloadOutlined, TranslationOutlined, SaveOutlined, LikeOutlined, DislikeOutlined, ScissorOutlined, PauseCircleOutlined, SwapOutlined } from '@ant-design/icons';
// 消息类型
import type { YuanUIMessage } from '../../../types/message';
// info 自定义操作项类型
import type { XBubbleExtraAction } from './XBubble.types';
// 兄弟消息导航器组件
import { SiblingNavigator } from '../SiblingNavigator/SiblingNavigator';
// 横向滚动容器 — Actions 按钮溢出处理
import { HorizontalScrollContainer } from '../HorizontalScrollContainer';
// 样式组件
import { FooterContainer, FooterActions } from './XBubble.styles';

// info 从 ActionsProps 派生操作项类型
type ActionType = ActionsProps['items'][number];

// info Actions 点击回调信息
interface ActionClickInfo {
  // info 操作项 key
  key: string;
}

// info XBubbleFooter Props 定义
interface XBubbleFooterProps {
  // info 消息数据
  message: YuanUIMessage;
  // info 是否为最后一条 assistant 消息（控制 Actions 是否常显）
  isLastAssistant?: boolean;
  // info 外部自定义操作项
  extraActions?: XBubbleExtraAction[];
  // info 复制回调
  onCopy?: (message: YuanUIMessage) => void;
  // info 重新生成回调
  onRegenerate?: (message: YuanUIMessage) => void;
  // info 翻译回调
  onTranslate?: (message: YuanUIMessage) => void;
  // info 编辑回调
  onEdit?: (message: YuanUIMessage) => void;
  // info 删除回调
  onDelete?: (message: YuanUIMessage) => void;
  // info 新建分支回调（透传给 SiblingNavigator）
  onNewBranch?: (message: YuanUIMessage) => void;
  // info 自定义操作项点击回调 — 当点击的 key 不属于内置操作时触发
  onCustomAction?: (actionKey: string, message: YuanUIMessage) => void;
  // info 导出回调
  onExport?: (message: YuanUIMessage) => void;
  // info 有用/无用回调
  onLike?: (message: YuanUIMessage) => void;
  // info 分割回调
  onSplit?: (message: YuanUIMessage) => void;
  // info 暂停回调
  onPause?: (message: YuanUIMessage) => void;
  // info 模型选择回调
  onModelSelect?: (message: YuanUIMessage) => void;
  // info 是否已点赞（用于切换有用/无用图标）
  liked?: boolean;
}

// info XBubbleFooter 组件 — 渲染操作按钮列表
export const XBubbleFooter: React.FC<XBubbleFooterProps> = ({
  message,
  isLastAssistant = false,
  extraActions,
  onCopy,
  onRegenerate,
  onTranslate,
  onEdit,
  onDelete,
  onNewBranch,
  onCustomAction,
  onExport,
  onLike,
  onSplit,
  onPause,
  onModelSelect,
  liked,
}) => {
  // info 构建操作项列表 — 根据角色区分可用操作
  const items = useMemo<ActionType[]>(() => {
    const actionItems: ActionType[] = [];

    // info 复制操作 — 所有角色共用，常规操作项（不使用 actionRender 以保证 onClick 触发）
    actionItems.push({
      key: 'copy',
      icon: <CopyOutlined />,
      label: '复制',
    });

    // info assistant 特有操作 — 翻译 + 重新生成 + 导出 + 有用/无用 + 分割 + 暂停 + 模型选择
    if (message.role === 'assistant') {
      actionItems.push({
        key: 'translate',
        icon: <TranslationOutlined />,
        label: '翻译',
      });
      actionItems.push({
        key: 'regenerate',
        icon: <ReloadOutlined />,
        label: '重新生成',
      });
      actionItems.push({
        key: 'export',
        icon: <SaveOutlined />,
        label: '导出',
      });
      actionItems.push({
        key: 'like',
        icon: liked ? <LikeOutlined /> : <DislikeOutlined />,
        label: liked ? '有用' : '无用',
      });
      actionItems.push({
        key: 'split',
        icon: <ScissorOutlined />,
        label: '分割',
      });
      actionItems.push({
        key: 'pause',
        icon: <PauseCircleOutlined />,
        label: '暂停',
      });
      actionItems.push({
        key: 'model-select',
        icon: <SwapOutlined />,
        label: '模型选择',
      });
    }

    // info user 特有操作 — 编辑
    if (message.role === 'user') {
      actionItems.push({
        key: 'edit',
        icon: <EditOutlined />,
        label: '编辑',
      });
    }

    // info 删除操作 — 所有角色共用，标记为危险操作
    actionItems.push({
      key: 'delete',
      icon: <DeleteOutlined />,
      label: '删除',
      danger: true,
    });

    // info 追加外部自定义操作项
    if (extraActions) {
      for (const action of extraActions) {
        actionItems.push({
          key: action.key,
          icon: action.icon,
          label: action.label,
          danger: action.danger,
        });
      }
    }

    return actionItems;
  }, [message.role, extraActions, liked]);

  // info 处理操作按钮点击 — 根据 key 路由到对应回调
  const handleClick = useCallback(
    (info: ActionClickInfo) => {
      switch (info.key) {
        case 'copy':
          // info 执行剪贴板复制 + 触发外部回调
          navigator.clipboard?.writeText(message.content);
          onCopy?.(message);
          break;
        case 'translate':
          onTranslate?.(message);
          break;
        case 'regenerate':
          onRegenerate?.(message);
          break;
        case 'edit':
          onEdit?.(message);
          break;
        case 'delete':
          onDelete?.(message);
          break;
        case 'export':
          onExport?.(message);
          break;
        case 'like':
          onLike?.(message);
          break;
        case 'split':
          onSplit?.(message);
          break;
        case 'pause':
          onPause?.(message);
          break;
        case 'model-select':
          onModelSelect?.(message);
          break;
        default:
          // info 非内置 key — 路由到自定义操作回调
          onCustomAction?.(info.key, message);
          break;
      }
    },
    [message, onCopy, onTranslate, onRegenerate, onEdit, onDelete, onCustomAction, onExport, onLike, onSplit, onPause, onModelSelect],
  );

  return (
    <FooterContainer>
      {/* info 兄弟消息导航器（仅当消息有兄弟时渲染） */}
      <SiblingNavigator message={message} onNewBranch={onNewBranch} />
      {/* info Actions 操作按钮组 — hover 显隐 + 横向滚动溢出处理 */}
      <FooterActions $alwaysVisible={isLastAssistant}>
        <HorizontalScrollContainer>
          <Actions items={items} onClick={handleClick} />
        </HorizontalScrollContainer>
      </FooterActions>
    </FooterContainer>
  );
};
