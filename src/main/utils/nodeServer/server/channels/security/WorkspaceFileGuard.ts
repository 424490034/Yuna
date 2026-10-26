import * as path from 'path';
import * as fs from 'fs/promises';
import * as os from 'os';
import { aiLogger } from '../../../../logger';

const MAX_FILE_SIZE_BYTES = 10 * 1024 * 1024; // 10MB

export interface FileAttachment {
  filename: string;
  data: string; // base64
  media_type: string;
  size: number;
}

// 简单的 MIME 类型推断
function inferMimeType(filename: string): string {
  const ext = path.extname(filename).toLowerCase();
  const mimeMap: Record<string, string> = {
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.png': 'image/png',
    '.gif': 'image/gif',
    '.webp': 'image/webp',
    '.svg': 'image/svg+xml',
    '.pdf': 'application/pdf',
    '.txt': 'text/plain',
    '.md': 'text/markdown',
    '.json': 'application/json',
    '.csv': 'text/csv',
    '.py': 'text/x-python',
    '.ts': 'text/typescript',
    '.js': 'text/javascript',
    '.html': 'text/html',
    '.css': 'text/css',
  };
  return mimeMap[ext] || 'application/octet-stream';
}

// info 文件类工具名集合（读写、编辑、列目录、搜索）
const FILE_ACCESS_TOOLS: ReadonlySet<string> = new Set([
  'Read',
  'read_file',
  'readFile',
  'readWorkspaceText',
  'readWorkspaceBinary',
  'Write',
  'write_file',
  'writeFile',
  'appendFile',
  'Edit',
  'edit_file',
  'MultiEdit',
  'NotebookEdit',
  'deletePath',
  'movePath',
  'copyPath',
  'createDirectories',
  'downloadFile',
  'listDirectory',
  'listFiles',
  'Glob',
  'Grep',
  'searchInFiles',
  'searchInFilesRg',
  'checkPathExists',
]);

// info 工具输入中的路径字段（按优先级依次提取）
const TOOL_PATH_FIELDS: readonly string[] = [
  'file_path',
  'path',
  'notebook_path',
  'source',
  'destination',
  'from',
  'to',
  'target',
  'outputPath',
  'relPath',
  'dirPath',
];

// info 渠道工具文件守卫结果
export type WorkspaceToolGuardDecision =
  | { proceed: true }
  | { proceed: false; rejectionMessage: string };

// info 判断工具是否属于文件访问面
export function isWorkspaceFileTool(toolName: string): boolean {
  return FILE_ACCESS_TOOLS.has(toolName);
}

// info 提取工具输入中的所有路径候选
function extractToolPaths(input: Record<string, unknown>): string[] {
  const paths: string[] = [];
  for (const field of TOOL_PATH_FIELDS) {
    const value = input[field];
    if (typeof value === 'string' && value.trim().length > 0) {
      paths.push(value.trim());
    }
  }
  return paths;
}

// info 解析真实路径；目标不存在时回退到最近已存在祖先并拼接剩余后缀
async function resolveRealOrNearest(targetPath: string): Promise<string> {
  const resolved = path.resolve(targetPath);
  try {
    return await fs.realpath(resolved);
  } catch {
    let current = path.dirname(resolved);
    while (current.length > 0) {
      try {
        const realAncestor = await fs.realpath(current);
        return path.resolve(realAncestor, path.relative(current, resolved));
      } catch {
        // info 当前层级不可解析，继续向上查找
      }
      const parent = path.dirname(current);
      if (parent === current) {
        break;
      }
      current = parent;
    }
    return resolved;
  }
}

// info 命令执行类工具名集合（Shell 内文件操作需额外解析路径）
const SHELL_TOOLS: ReadonlySet<string> = new Set([
  'Bash',
  'bash',
  'run_command',
  'executeCommand',
  'exec',
  'shell',
  'terminal',
]);

// info 从 shell 命令提取可能的文件路径（绝对路径、父目录逃逸、家目录）
function extractShellPaths(command: string): string[] {
  const tokens = command.match(/(?:[A-Za-z]:[\\/][^\s"'|&;<>]+|\/[^\s"'|&;<>]+|\.\.[\\/][^\s"'|&;<>]*|~[\\/][^\s"'|&;<>]*)/g) ?? [];
  return tokens
    .map((token) => token.replace(/[),]+$/, ''))
    .filter((token) => token.length > 1);
}

// info 判断工具是否文件类（含 shell）
function isPathSensitiveTool(toolName: string): boolean {
  return FILE_ACCESS_TOOLS.has(toolName) || SHELL_TOOLS.has(toolName);
}

// info 判断目标是否位于根目录内
function isInsideRoot(root: string, target: string): boolean {
  const relative = path.relative(root, target);
  return (
    relative === '' ||
    (relative !== '..' &&
      !relative.startsWith(`..${path.sep}`) &&
      !path.isAbsolute(relative))
  );
}

// info 归一化工作区根目录（未配置时返回空，调用方必须拒绝而不是回退进程目录）
export async function resolveWorkspaceToolRoots(
  workspaceRoots: readonly string[] | undefined,
): Promise<string[]> {
  const configured = (workspaceRoots ?? [])
    .map((root) => root.trim())
    .filter((root) => root.length > 0);
  if (configured.length === 0) {
    return [];
  }
  const roots: string[] = [];
  for (const candidate of configured) {
    const resolved = await resolveRealOrNearest(candidate);
    if (!roots.includes(resolved)) {
      roots.push(resolved);
    }
  }
  return roots;
}

// info 渠道文件工具读写边界守卫：所有文件类工具执行前校验路径是否在允许根内
export async function guardChannelToolFileAccess(args: {
  toolName: string;
  input: Record<string, unknown>;
  workspaceRoots: readonly string[] | undefined;
}): Promise<WorkspaceToolGuardDecision> {
  const { toolName, input, workspaceRoots } = args;
  // info 非文件/命令类工具直接放行
  if (!isPathSensitiveTool(toolName)) {
    return { proceed: true };
  }

  // info shell 命令解析命令字段中的路径；文件工具按字段提取
  const paths = SHELL_TOOLS.has(toolName)
    ? extractShellPaths(typeof input.command === 'string' ? input.command : '')
    : extractToolPaths(input);
  // info 未提供路径（如 Glob/Grep 从默认目录搜索）时交由工具自身处理；shell 无路径同样放行
  if (paths.length === 0) {
    return { proceed: true };
  }

  try {
    const roots = await resolveWorkspaceToolRoots(workspaceRoots);
    if (roots.length === 0) {
      return {
        proceed: false,
        rejectionMessage: '文件访问被拒绝：未配置渠道工作目录',
      };
    }
    const primaryRoot = roots[0];
    for (const rawPath of paths) {
      const expanded = rawPath.startsWith('~')
        ? path.join(os.homedir(), rawPath.slice(1))
        : rawPath;
      const candidate = path.isAbsolute(expanded)
        ? path.resolve(expanded)
        : path.resolve(primaryRoot, expanded);
      const realCandidate = await resolveRealOrNearest(candidate);
      const allowed = roots.some((root) => isInsideRoot(root, realCandidate));
      if (!allowed) {
        aiLogger.warn(
          `[WorkspaceFileGuard] 渠道工具越界拦截: tool=${toolName} path=${rawPath} roots=${roots.join(', ')}`,
        );
        return {
          proceed: false,
          rejectionMessage: `文件访问被拒绝：路径越界（仅允许访问工作目录: ${roots.join(', ')}）`,
        };
      }
    }
    return { proceed: true };
  } catch (err) {
    aiLogger.warn(
      `[WorkspaceFileGuard] 渠道工具路径校验失败: tool=${toolName} err=${String(err)}`,
    );
    return {
      proceed: false,
      rejectionMessage: `文件访问被拒绝：路径校验失败（${err instanceof Error ? err.message : String(err)}）`,
    };
  }
}

export async function resolveWorkspaceFile(
  workspaceRoot: string,
  userPath: string,
): Promise<FileAttachment> {
  const resolved = path.resolve(workspaceRoot, userPath);

  // 解引用工作区根目录，确保一致性
  let realRoot: string;
  try {
    realRoot = await fs.realpath(workspaceRoot);
  } catch {
    throw new Error(`工作区根目录不存在: ${workspaceRoot}`);
  }

  // 第一层路径越界检查：基于 resolved 路径（不要求文件存在）
  const relative = path.relative(realRoot, resolved);
  if (relative.startsWith('..') || path.isAbsolute(relative)) {
    aiLogger.warn(
      `[WorkspaceFileGuard] 路径越界拦截: ${resolved} 不在 ${realRoot} 内`,
    );
    throw new Error('文件访问被拒绝：路径越界');
  }

  // 解引用目标路径，防止符号链接逃逸
  let realTarget: string;
  try {
    realTarget = await fs.realpath(resolved);
  } catch {
    throw new Error(`文件不存在或无法访问: ${userPath}`);
  }

  // 第二层路径越界检查：基于真实路径
  const separator = path.sep;
  if (!realTarget.startsWith(realRoot + separator) && realTarget !== realRoot) {
    aiLogger.warn(
      `[WorkspaceFileGuard] 路径越界拦截: ${realTarget} 不在 ${realRoot} 内`,
    );
    throw new Error('文件访问被拒绝：路径越界');
  }

  // 检查文件类型和大小
  let fd: fs.FileHandle | undefined;
  try {
    fd = await fs.open(realTarget, 'r');
    const stat = await fd.stat();
    if (!stat.isFile()) {
      throw new Error('不是常规文件');
    }
    if (stat.size > MAX_FILE_SIZE_BYTES) {
      throw new Error(`文件过大（最大 ${MAX_FILE_SIZE_BYTES / 1024 / 1024}MB）`);
    }

    const buffer = Buffer.alloc(stat.size);
    await fd.read(buffer, 0, stat.size, 0);

    const filename = path.basename(realTarget);
    return {
      filename,
      data: buffer.toString('base64'),
      media_type: inferMimeType(filename),
      size: stat.size,
    };
  } finally {
    if (fd !== undefined) {
      await fd.close().catch(() => {});
    }
  }
}