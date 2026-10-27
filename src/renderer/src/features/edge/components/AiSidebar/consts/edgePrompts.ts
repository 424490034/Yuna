// info [P4 待删除] 当前无引用：快捷指令已由 QuickActions 默认分组承载，保留至 P4 清理
import {
  FileSearchOutlined,
  GlobalOutlined,
  LinkOutlined,
  ReadOutlined,
  BulbOutlined,
  CameraOutlined,
  AimOutlined,
  MessageOutlined,
} from '@ant-design/icons';
import React from 'react';
import { Color } from '../../../../../styles/Color';

// info 快捷提示图标通用样式（主色）
const iconStyle: React.CSSProperties = {
  color: Color.Primary,
  fontSize: 16,
};

// info Edge AI 快捷操作（围绕当前页面上下文）
export const EDGE_QUICK_ACTIONS = {
  key: '1',
  label: '快捷操作',
  children: [
    {
      key: '1-1',
      icon: React.createElement(ReadOutlined, { style: iconStyle }),
      label: '总结页面',
      description: '请总结当前页面的核心内容',
    },
    {
      key: '1-2',
      icon: React.createElement(GlobalOutlined, { style: iconStyle }),
      label: '翻译为中文',
      description: '请将当前页面的主要内容翻译为中文',
    },
    {
      key: '1-3',
      icon: React.createElement(BulbOutlined, { style: iconStyle }),
      label: '要点提取',
      description: '请提取当前页面的要点，以列表形式呈现',
    },
    {
      key: '1-4',
      icon: React.createElement(LinkOutlined, { style: iconStyle }),
      label: '链接清单',
      description: '请列出当前页面中的所有重要链接',
    },
    {
      key: '1-5',
      icon: React.createElement(FileSearchOutlined, { style: iconStyle }),
      label: '关键词分析',
      description: '请分析当前页面的关键词和主题',
    },
  ],
};

// info Edge AI 功能指南（介绍核心能力）
export const EDGE_FEATURE_GUIDE = {
  key: '2',
  label: '功能指南',
  children: [
    {
      key: '2-1',
      icon: React.createElement(CameraOutlined, { style: iconStyle }),
      label: '整页分析',
      description: '点击工具栏的相机图标，AI 将获取整页内容进行分析',
    },
    {
      key: '2-2',
      icon: React.createElement(AimOutlined, { style: iconStyle }),
      label: '元素分析',
      description: '点击工具栏的靶心图标，选择页面元素让 AI 解读',
    },
    {
      key: '2-3',
      icon: React.createElement(MessageOutlined, { style: iconStyle }),
      label: '自由对话',
      description: '直接输入问题，AI 基于当前页面上下文智能回答',
    },
  ],
};
