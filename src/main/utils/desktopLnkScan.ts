import { execFile } from 'child_process';
import { promisify } from 'util';
import fs from 'fs';
import os from 'os';
import path from 'path';
import crypto from 'crypto';
import { ScanEntry, ScanSource } from './nodeServer/types/desktopLnk';

const execFileAsync = promisify(execFile);

// 读注册表 User Shell Folders 的 Desktop，失败返回空串（降级默认路径）
async function readRegistryDesktop(): Promise<string> {
  try {
    const { stdout } = await execFileAsync('reg', [
      'query',
      'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\User Shell Folders',
      '/v',
      'Desktop',
    ]);
    const match = stdout.match(/Desktop\s+REG_EXPAND_SZ\s+(.+)/i);
    if (!match?.[1]) return '';
    // 展开 %USERPROFILE% 等环境变量
    return match[1].trim().replace(/%([^%]+)%/g, (_m, v: string) => process.env[v] ?? _m);
  } catch {
    return '';
  }
}

// 解析 4 个扫描来源：桌面顶层（depth 0）+ 开始菜单递归（depth 大数）
export async function resolveScanSources(): Promise<ScanSource[]> {
  const home = os.homedir();
  const regDesktop = await readRegistryDesktop();
  const publicRoot = process.env.PUBLIC ?? 'C:\\Users\\Public';
  const programData = process.env.PROGRAMDATA ?? 'C:\\ProgramData';
  return [
    { id: 'userDesktop', dir: regDesktop || path.join(home, 'Desktop'), depth: 0 },
    { id: 'publicDesktop', dir: path.join(publicRoot, 'Desktop'), depth: 0 },
    {
      id: 'userStartMenu',
      dir: path.join(
        home,
        'AppData',
        'Roaming',
        'Microsoft',
        'Windows',
        'Start Menu',
        'Programs',
      ),
      depth: 32,
    },
    {
      id: 'publicStartMenu',
      dir: path.join(programData, 'Microsoft', 'Windows', 'Start Menu', 'Programs'),
      depth: 32,
    },
  ];
}

// 判断相对深度是否在允许范围内（0 = 仅当前目录）
export function isWithinDepth(relPath: string, depth: number): boolean {
  if (depth === 0) return relPath.indexOf('\\') === -1;
  const parts = relPath.split('\\').filter(Boolean);
  return parts.length - 1 <= depth;
}

// 异步递归列取目录内 .lnk，返回 path + mtimeMs（目录不存在或单项失败均容错跳过）
export async function listLnkEntries(source: ScanSource): Promise<ScanEntry[]> {
  const result: ScanEntry[] = [];
  const walk = async (dir: string, rel: string): Promise<void> => {
    let dirents: fs.Dirent[];
    try {
      dirents = await fs.promises.readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const d of dirents) {
      const full = path.join(dir, d.name);
      const nextRel = rel ? `${rel}\\${d.name}` : d.name;
      if (d.isDirectory()) {
        if (isWithinDepth(nextRel, source.depth)) await walk(full, nextRel);
      } else if (d.isFile() && path.extname(d.name).toLowerCase() === '.lnk') {
        try {
          const st = await fs.promises.stat(full);
          result.push({ path: full, mtimeMs: st.mtimeMs, source: source.id });
        } catch {
          /* 单项 stat 失败跳过，不中断整体扫描 */
        }
      }
    }
  };
  await walk(source.dir, '');
  return result;
}

// 基于 path+mtime 排序哈希，用于缓存签名比对（顺序不敏感）
export function getScanSignature(entries: ScanEntry[]): string {
  const canonical = [...entries]
    .sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0))
    .map((e) => `${e.path}:${Math.round(e.mtimeMs)}`)
    .join('\n');
  return crypto.createHash('sha256').update(canonical).digest('hex');
}