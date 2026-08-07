// info Composer 工具栏清单定义
// info 定义各工具栏按钮的静态元数据（图标、排序、标签、可见作用域）

import React from 'react';
import {
  PaperClipOutlined,
  PictureOutlined,
  GlobalOutlined,
  FileSearchOutlined,
  ThunderboltOutlined,
  AimOutlined,
  SafetyCertificateOutlined,
} from '@ant-design/icons';
import type { ComposerToolScope } from './types';
import type { ToolComposerToolbarContribution } from './types';

// info 工具栏清单内部定义
interface ComposerToolbarManifestDef {
  // info 工具栏贡献
  toolbar: ToolComposerToolbarContribution;
  // info 标签
  label: string;
  // info 可见作用域
  visibleInScopes: ComposerToolScope[];
}

// info 工具栏清单（对外暴露）
export interface ComposerToolbarManifest extends ToolComposerToolbarContribution {
  // info 标签
  label: string;
}

// info 工具栏清单定义类型
export type ComposerToolbarManifestDefinition = ComposerToolbarManifestDef;

// info 附件工具栏清单
export const ATTACHMENT_TOOLBAR_MANIFEST: ComposerToolbarManifestDef = {
  toolbar: {
    id: 'attachment',
    kind: 'dialog',
    order: 10,
    icon: React.createElement(PaperClipOutlined),
  },
  label: '上传附件',
  visibleInScopes: ['chat', 'agent', 'quick-assistant', 'painting'],
};

// info 生成图片工具栏清单
export const GENERATE_IMAGE_TOOLBAR_MANIFEST: ComposerToolbarManifestDef = {
  toolbar: {
    id: 'generate-image',
    kind: 'command',
    order: 20,
    icon: React.createElement(PictureOutlined),
  },
  label: '生成图片',
  visibleInScopes: ['chat'],
};

// info 网络搜索工具栏清单
export const WEB_SEARCH_TOOLBAR_MANIFEST: ComposerToolbarManifestDef = {
  toolbar: {
    id: 'web-search',
    kind: 'command',
    order: 30,
    icon: React.createElement(GlobalOutlined),
  },
  label: '网络搜索',
  visibleInScopes: ['chat'],
};

// info 知识库工具栏清单
export const KNOWLEDGE_BASE_TOOLBAR_MANIFEST: ComposerToolbarManifestDef = {
  toolbar: {
    id: 'knowledge-base',
    kind: 'panel',
    order: 40,
    icon: React.createElement(FileSearchOutlined),
  },
  label: '知识库',
  visibleInScopes: ['chat', 'agent'],
};

// info 快捷短语工具栏清单
export const QUICK_PHRASES_TOOLBAR_MANIFEST: ComposerToolbarManifestDef = {
  toolbar: {
    id: 'quick-phrases',
    kind: 'panel',
    order: 70,
    icon: React.createElement(ThunderboltOutlined),
  },
  label: '提示词',
  visibleInScopes: ['chat', 'agent', 'quick-assistant', 'painting'],
};

// info 权限模式工具栏清单
export const PERMISSION_MODE_TOOLBAR_MANIFEST: ComposerToolbarManifestDef = {
  toolbar: {
    id: 'permission-mode',
    kind: 'group',
    order: 80,
    icon: React.createElement(AimOutlined),
  },
  label: '权限模式',
  visibleInScopes: ['agent'],
};

// info 执行模式工具栏清单(Claude SDK 执行模式选择)
export const EXECUTION_MODE_TOOLBAR_MANIFEST: ComposerToolbarManifestDef = {
  toolbar: {
    id: 'execution-mode',
    kind: 'group',
    order: 85,
    icon: React.createElement(SafetyCertificateOutlined),
  },
  label: '执行模式',
  visibleInScopes: ['chat'],
};

// info 全部工具栏清单
const COMPOSER_TOOLBAR_MANIFESTS: ComposerToolbarManifestDef[] = [
  ATTACHMENT_TOOLBAR_MANIFEST,
  GENERATE_IMAGE_TOOLBAR_MANIFEST,
  WEB_SEARCH_TOOLBAR_MANIFEST,
  KNOWLEDGE_BASE_TOOLBAR_MANIFEST,
  QUICK_PHRASES_TOOLBAR_MANIFEST,
  PERMISSION_MODE_TOOLBAR_MANIFEST,
  EXECUTION_MODE_TOOLBAR_MANIFEST,
];

// info 获取指定作用域的工具栏清单（仅按作用域过滤，不评估模型依赖条件）
export const getComposerToolbarManifestsForScope = (
  scope: ComposerToolScope,
  _t?: (key: string) => string,
): ComposerToolbarManifest[] =>
  COMPOSER_TOOLBAR_MANIFESTS.filter((manifest) => manifest.visibleInScopes.includes(scope))
    .map((manifest) => ({
      ...manifest.toolbar,
      label: manifest.label,
    }))
    .sort((left, right) => left.order - right.order);