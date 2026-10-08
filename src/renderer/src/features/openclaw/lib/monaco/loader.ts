/**
 * 自托管 Monaco Editor 加载器。
 *
 * 通过 Vite 的 `?worker` 导入方式本地打包编辑器及语言 worker，
 * 使每个预览叠加层都可以在没有外部 CDN 的情况下启动 Monaco。
 *
 * 要点：
 * - 本模块仅负责配置 MonacoEnvironment 并导出 monaco 实例和语言映射工具函数。
 */
// info 显式走官方包子路径：openclaw 未接入扩展宿主，须与下方官方 worker 保持同一实例，
// info 避免裸包名被重定向到 @codingame 编辑器 API 后出现「编辑器与服务版本不一致」
import * as monaco from 'monaco-editor/esm/vs/editor/editor.api';
import editorWorker from 'monaco-editor/esm/vs/editor/editor.worker?worker';
import jsonWorker from 'monaco-editor/esm/vs/language/json/json.worker?worker';
import tsWorker from 'monaco-editor/esm/vs/language/typescript/ts.worker?worker';
import cssWorker from 'monaco-editor/esm/vs/language/css/css.worker?worker';
import htmlWorker from 'monaco-editor/esm/vs/language/html/html.worker?worker';

/** Monaco 环境配置接口 */
interface MonacoEnvironment {
  getWorker(workerId: string, label: string): Worker;
}

/* 自行挂载 self.MonacoEnvironment，避免依赖 @monaco-editor/react 的默认 CDN loader */
(self as unknown as { MonacoEnvironment: MonacoEnvironment }).MonacoEnvironment = {
  getWorker(_workerId: string, label: string): Worker {
    if (label === 'json') return new jsonWorker();
    if (label === 'typescript' || label === 'javascript') return new tsWorker();
    if (label === 'css' || label === 'scss' || label === 'less') return new cssWorker();
    if (label === 'html' || label === 'handlebars' || label === 'razor') return new htmlWorker();
    return new editorWorker();
  },
};

export { monaco };

/** 文件扩展名到 Monaco 语言的映射表 */
const EXT_LANGUAGE_MAP: Record<string, string> = {
  '.ts': 'typescript',
  '.tsx': 'typescript',
  '.js': 'javascript',
  '.jsx': 'javascript',
  '.mjs': 'javascript',
  '.cjs': 'javascript',
  '.json': 'json',
  '.html': 'html',
  '.htm': 'html',
  '.css': 'css',
  '.scss': 'scss',
  '.less': 'less',
  '.md': 'markdown',
  '.markdown': 'markdown',
  '.yaml': 'yaml',
  '.yml': 'yaml',
  '.toml': 'plaintext',
  '.xml': 'xml',
  '.py': 'python',
  '.rb': 'ruby',
  '.go': 'go',
  '.rs': 'rust',
  '.java': 'java',
  '.kt': 'kotlin',
  '.swift': 'swift',
  '.sh': 'shell',
  '.bash': 'shell',
  '.zsh': 'shell',
  '.ps1': 'powershell',
  '.sql': 'sql',
  '.dart': 'dart',
  '.php': 'php',
  '.c': 'c',
  '.cc': 'cpp',
  '.cpp': 'cpp',
  '.h': 'cpp',
  '.hpp': 'cpp',
  '.cs': 'csharp',
  '.vue': 'html',
  '.dockerfile': 'dockerfile',
};

/**
 * 根据文件扩展名获取对应的 Monaco 语言标识
 * @param ext - 文件扩展名（含点，如 ".ts"）
 * @returns Monaco 语言标识，未匹配时返回 'plaintext'
 */
export function languageForExt(ext: string): string {
  if (!ext) return 'plaintext';
  const lower = ext.toLowerCase();
  return EXT_LANGUAGE_MAP[lower] ?? 'plaintext';
}

/**
 * 根据文件路径获取对应的 Monaco 语言标识
 * @param path - 文件路径
 * @returns Monaco 语言标识，未匹配时返回 'plaintext'
 */
export function languageForPath(path: string): string {
  if (!path) return 'plaintext';
  const norm = path.replace(/\\/g, '/').toLowerCase();
  if (norm.endsWith('/dockerfile') || norm === 'dockerfile') return 'dockerfile';
  const dot = norm.lastIndexOf('.');
  if (dot < 0) return 'plaintext';
  return languageForExt(norm.slice(dot));
}
