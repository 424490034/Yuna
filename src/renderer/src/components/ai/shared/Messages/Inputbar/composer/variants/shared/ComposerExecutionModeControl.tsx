// info Composer 执行模式控件组件
// info 提供 Claude SDK 执行模式（permission mode）选择：默认 / 接受编辑 / 计划模式 / 绕过权限
// info 参考 ComposerSpeedControl.tsx 的 Popover 模式设计

import React, { useCallback } from 'react';
import { Button, Popover, Radio } from 'antd';
import { ChevronDown, Shield } from 'lucide-react';

// info 执行模式选项类型
export interface ExecutionModeOption {
  // info 模式标识
  mode: string;
  // info 显示标签
  label: string;
  // info 描述文本
  description: string;
  // info 是否为危险操作（绕过权限等）
  dangerous?: boolean;
}

// info Composer 执行模式控件属性
export interface ComposerExecutionModeControlProps {
  // info 当前执行模式
  currentMode: string;
  // info 可用的执行模式选项列表
  options: readonly ExecutionModeOption[];
  // info 执行模式变更回调
  onModeChange: (mode: string) => void;
  // info 是否禁用
  disabled?: boolean;
}

// info 执行模式标签映射（中文显示）
const MODE_LABEL_MAP: Record<string, string> = {
  default: '默认',
  acceptEdits: '接受编辑',
  plan: '计划模式',
  bypassPermissions: '绕过权限',
};

// info Composer 执行模式控件
// info 提供 Popover 浮动卡片 + Radio.Group 单选选择执行模式
export function ComposerExecutionModeControl({
  currentMode,
  options,
  onModeChange,
  disabled = false,
}: ComposerExecutionModeControlProps) {
  // info 当前模式标签
  const currentLabel = MODE_LABEL_MAP[currentMode] ?? currentMode;

  // info 处理模式变更
  const handleModeChange = useCallback(
    (mode: string) => {
      onModeChange(mode);
    },
    [onModeChange],
  );

  // info 弹出面板内容
  const popoverContent = (
    <div className="w-64 overflow-hidden rounded-md text-xs">
      <div className="flex h-10 items-center px-3 border-b border-gray-100">
        <span className="text-gray-500 font-medium">执行模式</span>
        <span className="ml-auto text-gray-400">{currentLabel}</span>
      </div>
      <div className="p-1">
        <Radio.Group
          value={currentMode}
          className="w-full"
          onChange={(e) => handleModeChange(e.target.value)}
        >
          {options.map((option) => (
            <label
              key={option.mode}
              className={`flex cursor-pointer items-start gap-3 rounded-md px-3 py-2.5 text-xs hover:bg-gray-50 ${
                currentMode === option.mode ? 'bg-blue-50' : ''
              }`}
            >
              <Radio
                value={option.mode}
                className="mt-0.5"
              />
              <div className="flex-1 min-w-0">
                <div className={`font-medium text-sm ${
                  option.dangerous ? 'text-red-600' : 'text-gray-900'
                }`}>
                  {option.label}
                </div>
                <div className="text-gray-500 mt-0.5 leading-relaxed">
                  {option.description}
                </div>
              </div>
              {currentMode === option.mode && (
                <span className="text-blue-500 text-xs mt-0.5 shrink-0">✓</span>
              )}
            </label>
          ))}
        </Radio.Group>
      </div>
    </div>
  );

  // info 触发器按钮标签
  const triggerLabel = currentLabel || '执行模式';

  return (
    <Popover
      content={popoverContent}
      trigger="click"
      placement="bottomLeft"
      arrow={false}
      overlayStyle={{ padding: 0 }}
    >
      <Button
        type="text"
        size="small"
        disabled={disabled}
        className="h-8 gap-1 rounded-md px-2.5 text-gray-500 text-xs hover:text-gray-900"
        aria-label="执行模式"
        icon={<Shield size={14} className="shrink-0" />}
      >
        <span className="truncate max-w-20">{triggerLabel}</span>
        <ChevronDown size={13} className="shrink-0 text-gray-400" />
      </Button>
    </Popover>
  );
}

export default ComposerExecutionModeControl;