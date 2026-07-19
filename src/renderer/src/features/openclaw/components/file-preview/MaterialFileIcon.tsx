/**
 * 物料文件图标
 * 根据文件扩展名显示对应的文件类型图标
 * 简化实现，不依赖 material-file-icons npm 包
 */
import { useMemo } from 'react';
import { cn } from '../../lib/utils';

/* 文件扩展名 → 颜色映射 */
const EXT_COLORS: Record<string, string> = {
  ts: 'text-blue-500',
  tsx: 'text-blue-600',
  js: 'text-yellow-500',
  jsx: 'text-yellow-600',
  json: 'text-green-500',
  md: 'text-gray-500',
  css: 'text-purple-500',
  scss: 'text-pink-500',
  html: 'text-orange-500',
  svg: 'text-orange-400',
  py: 'text-blue-400',
  rs: 'text-orange-600',
  go: 'text-cyan-500',
  yaml: 'text-red-400',
  yml: 'text-red-400',
  toml: 'text-red-400',
  sql: 'text-indigo-500',
  sh: 'text-green-600',
  bash: 'text-green-600',
  zsh: 'text-green-600',
  dockerfile: 'text-blue-500',
  gitignore: 'text-gray-400',
  env: 'text-yellow-400',
  lock: 'text-red-500',
  png: 'text-purple-400',
  jpg: 'text-purple-400',
  jpeg: 'text-purple-400',
  gif: 'text-purple-400',
  webp: 'text-purple-400',
  ico: 'text-purple-400',
  pdf: 'text-red-500',
  txt: 'text-gray-400',
  xml: 'text-orange-300',
  vue: 'text-green-500',
  svelte: 'text-orange-500',
  mjs: 'text-yellow-500',
  cjs: 'text-yellow-500',
  dts: 'text-blue-500',
  test: 'text-green-400',
  spec: 'text-green-400',
};

/* 默认图标标记 */
const DEFAULT_ICON = '📄';

/* 扩展名 → 图标映射 */
const EXT_ICONS: Record<string, string> = {
  ts: '𝚻',
  tsx: '⚛',
  js: '🟨',
  jsx: '⚛',
  json: '{}',
  md: '📝',
  css: '#',
  html: '🌐',
  svg: '🖼',
  py: '🐍',
  rs: '🦀',
  go: '🔷',
  yaml: '📋',
  sql: '🗄',
  sh: '⌨',
  png: '🖼',
  jpg: '🖼',
  pdf: '📕',
  txt: '📄',
  xml: '📰',
  vue: '💚',
};

interface MaterialFileIconProps {
  filename: string;
  className?: string;
}

export function MaterialFileIcon({ filename, className }: MaterialFileIconProps) {
  const ext = useMemo(() => {
    const name = filename || 'file';
    const dotIndex = name.lastIndexOf('.');
    if (dotIndex === -1) return '';
    return name.slice(dotIndex + 1).toLowerCase();
  }, [filename]);

  const colorClass = EXT_COLORS[ext] || 'text-muted-foreground';
  const icon = EXT_ICONS[ext] || DEFAULT_ICON;

  return (
    <span
      aria-hidden="true"
      className={cn('inline-flex shrink-0 items-center justify-center text-xs', colorClass, className)}
    >
      {icon}
    </span>
  );
}