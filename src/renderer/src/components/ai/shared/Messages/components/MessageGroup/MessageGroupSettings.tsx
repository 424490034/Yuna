// info MessageGroupSettings — 多模型组布局设置弹窗
// info 支持网格列数配置和布局样式切换

import React, { useCallback } from 'react';
import { Slider } from 'antd';
import { AppstoreOutlined, BarsOutlined, ColumnWidthOutlined, BlockOutlined } from '@ant-design/icons';
import type { MessageGroupSettingsProps } from './MessageGroup.types';
import type { MultiModelMessageStyle } from './messageGroupLayout';
import * as S from './MessageGroup.styles';

/** 布局选项定义 */
const LAYOUT_OPTIONS: { value: MultiModelMessageStyle; label: string; icon: React.ReactNode }[] = [
  { value: 'fold', label: '折叠', icon: <BlockOutlined /> },
  { value: 'vertical', label: '纵向', icon: <BarsOutlined /> },
  { value: 'horizontal', label: '横向', icon: <ColumnWidthOutlined /> },
  { value: 'grid', label: '网格', icon: <AppstoreOutlined /> },
];

/**
 * MessageGroupSettings — 多模型组布局设置弹窗内容组件。
 */
export const MessageGroupSettings: React.FC<MessageGroupSettingsProps> = ({
  gridColumns,
  onGridColumnsChange,
  layout,
  onLayoutChange,
}) => {
  // info 布局切换
  const handleLayoutClick = useCallback(
    (value: MultiModelMessageStyle) => {
      onLayoutChange(value);
    },
    [onLayoutChange],
  );

  // info 网格列数变更
  const handleSliderChange = useCallback(
    (value: number | null) => {
      if (value !== null) {
        onGridColumnsChange(value);
      }
    },
    [onGridColumnsChange],
  );

  return (
    <S.SettingsContent>
      {/* 布局样式切换 */}
      <S.SettingRow>
        <S.SettingLabel>布局样式</S.SettingLabel>
        <S.LayoutOptions>
          {LAYOUT_OPTIONS.map((opt) => (
            <S.LayoutOption
              key={opt.value}
              $active={layout === opt.value}
              onClick={() => handleLayoutClick(opt.value)}
            >
              {opt.icon}
              {opt.label}
            </S.LayoutOption>
          ))}
        </S.LayoutOptions>
      </S.SettingRow>

      {/* 网格列数配置（仅 grid 布局生效） */}
      {layout === 'grid' && (
        <S.SettingRow>
          <S.SettingLabel>网格列数: {gridColumns}</S.SettingLabel>
          <Slider
            min={2}
            max={6}
            value={gridColumns}
            onChange={handleSliderChange}
            marks={{ 2: '2', 3: '3', 4: '4', 5: '5', 6: '6' }}
          />
        </S.SettingRow>
      )}
    </S.SettingsContent>
  );
};