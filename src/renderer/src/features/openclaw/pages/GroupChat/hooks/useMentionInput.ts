/**
 * @提及输入处理 Hook
 * 检测@触发、管理提及标签、处理键盘事件
 * 参照Botgroup.chat的ChatInput @触发逻辑
 */
import { useCallback } from 'react';
import { useMentionStore } from '../stores/mentionStore';

/* useMentionInput 返回值 */
interface UseMentionInputReturn {
  /* 处理输入变化，检测@触发 */
  handleInputChange: (value: string, cursorPosition: number) => void;
  /* 处理键盘事件（Esc关闭选择器） */
  handleKeyDown: (e: React.KeyboardEvent) => void;
  /* 当前提及标签列表 */
  mentionTags: Array<{
    id: string;
    roleId: string;
    roleName: string;
    avatar: string;
  }>;
  /* 选择器是否可见 */
  isPickerVisible: boolean;
  /* 过滤文本 */
  filterText: string;
  /* 清理标签（发送后） */
  clearTags: () => void;
}

/**
 * @提及输入处理Hook
 */
export function useMentionInput(): UseMentionInputReturn {
  /* Store */
  const isPickerVisible = useMentionStore((s) => s.isPickerVisible);
  const pickerFilterText = useMentionStore((s) => s.pickerFilterText);
  const activeMentionTags = useMentionStore((s) => s.activeMentionTags);
  const showPicker = useMentionStore((s) => s.showPicker);
  const hidePicker = useMentionStore((s) => s.hidePicker);
  const updateFilterText = useMentionStore((s) => s.updateFilterText);
  const clearActiveMentionTags = useMentionStore((s) => s.clearActiveMentionTags);

  /* 处理输入变化，检测@触发 */
  const handleInputChange = useCallback(
    (value: string, cursorPosition: number) => {
      /* 检测@字符触发 */
      if (cursorPosition > 0 && value[cursorPosition - 1] === '@') {
        /* 前一个字符为空格或行首时触发选择器 */
        const prevChar = cursorPosition >= 2 ? value[cursorPosition - 2] : ' ';
        if (prevChar === ' ' || prevChar === '\n' || cursorPosition === 1) {
          showPicker(cursorPosition - 1);
          return;
        }
      }

      /* 如果选择器可见，更新过滤文本 */
      if (isPickerVisible) {
        /* 从@位置到当前光标位置提取过滤文本 */
        const triggerPos = useMentionStore.getState().pickerTriggerPosition;
        const filterText = value.slice(triggerPos + 1, cursorPosition);
        /* 如果光标移到@之前或遇到空格，关闭选择器 */
        if (cursorPosition <= triggerPos || filterText.includes(' ')) {
          hidePicker();
        } else {
          updateFilterText(filterText);
        }
      }
    },
    [isPickerVisible, showPicker, hidePicker, updateFilterText],
  );

  /* 处理键盘事件 */
  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      if (e.key === 'Escape' && isPickerVisible) {
        e.preventDefault();
        hidePicker();
      }
    },
    [isPickerVisible, hidePicker],
  );

  /* 清理标签 */
  const clearTags = useCallback(() => {
    clearActiveMentionTags();
  }, [clearActiveMentionTags]);

  /* 简化标签数据 */
  const mentionTags = activeMentionTags.map((tag) => ({
    id: tag.id,
    roleId: tag.roleId,
    roleName: tag.roleName,
    avatar: tag.avatar,
  }));

  return {
    handleInputChange,
    handleKeyDown,
    mentionTags,
    isPickerVisible,
    filterText: pickerFilterText,
    clearTags,
  };
}
