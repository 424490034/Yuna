import path from 'node:path';
import { existsSync as nodeFsExistsSync } from 'node:fs';
import {
  resolveChannelTarget,
  rootKeyFromOptions,
  asRecord,
  asString,
  argAt,
  type WorkspaceHandlerMap,
} from './workspaceRpcShared';
import { collectFiles } from './workspaceFileListCore';
import {
  MAX_SYMBOL_HITS,
  searchSymbolsInWorkspace,
} from './workspaceSymbolSearchCore';
import {
  getWorkspaceIndexStatus,
  listWorkspaceIndexFiles,
  narrowWorkspaceFileSearchCandidates,
  toWorkspaceRelativeKey,
  workspaceIndexFileKey,
} from './workspaceIndexAdapter';
import {
  searchScoredFilesReport,
  highlightSubstringMatches,
  prepareQuery,
  type HighlightRange,
  type ScoredFileItem,
  type SearchAdaptiveOptions,
} from './fuzzyFileSearchCore';

/** 读取可选布尔入参（非布尔返回 undefined，交由核心缺省） */
function optionalBoolean(value: unknown): boolean | undefined {
  return typeof value === 'boolean' ? value : undefined;
}

/** 读取可选非负数值入参（非法返回 undefined，交由核心缺省） */
function optionalNonNegativeNumber(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : undefined;
}

/** 文件列表/模糊搜索/符号搜索动作 */
export const searchHandlers: WorkspaceHandlerMap = {
  // info 全量相对路径列表（按需拉取；仅文件，目录项由文件树按需加载；可选 rootKey 指向参考项目）
  'workspace:listFiles': async ({ folders, root, args }) => {
    if (!root) {
      return { ok: false, error: 'no-workspace' };
    }
    const target = resolveChannelTarget(folders, rootKeyFromOptions(argAt(args, 0)), '');
    if (!target) {
      return { ok: false, error: 'path-outside-workspace' };
    }
    const all = await collectFiles(target.abs);
    const paths = all.filter((p) => !p.endsWith('/'));
    return { ok: true, paths };
  },

  // info 文件名模糊搜索（top-K；fuzzyScorer 评分排序 + 高亮区间 + 相对路径直接命中；
  // info git 变更/recent 提权；仅文件；工作区未挂载返回空；可选 rootKey 指向参考项目）
  'workspace:searchFiles': async ({ folders, root, args }) => {
    const payload = asRecord(argAt(args, 0));
    const query = asString(payload.query).trim();
    const limit = typeof payload.limit === 'number' ? payload.limit : 60;
    if (!root || !query) {
      return { ok: true, items: [] };
    }
    const target = resolveChannelTarget(folders, rootKeyFromOptions(payload), '');
    if (!target) {
      return { ok: true, items: [] };
    }
    // info 读取渲染层透传的 git 变更路径（正斜杠相对路径）
    const gitChangedPaths = Array.isArray(payload.gitChangedPaths)
      ? payload.gitChangedPaths.filter((p): p is string => typeof p === 'string')
      : [];
    const recentPaths = Array.isArray(payload.recentPaths)
      ? payload.recentPaths.filter((p): p is string => typeof p === 'string')
      : [];
    const absRoot = target.abs;
    // info quickOpen 文件清单由索引适配层统一取数（共享缓存/增量失效，避免各自全树重扫）
    const files = await listWorkspaceIndexFiles(absRoot);
    // info 相对路径/绝对路径直接命中校验：query 含分隔符时，命中者按原样置顶返回
    const resolveExactPath = (absOrRel: string): boolean => {
      // info 统一键归一：绝对路径按根剥离为相对，再与索引结果比对
      const normalized = toWorkspaceRelativeKey(absRoot, absOrRel);
      if (files.includes(normalized)) {
        return true;
      }
      return nodeFsExistsSync(path.join(absRoot, normalized));
    };
    // info 倒排候选收窄：先按字符位图缩小候选，再走精确评分；不可收窄时回退全量清单
    const narrowing = narrowWorkspaceFileSearchCandidates(absRoot, files, prepareQuery(query));
    const searchPool = narrowing.candidates ?? files;
    // info 高频字符/候选过大时启用前缀/后缀/长度/采样有界评分，避免全量 O(n) 评分；
    // info 回退策略可由调用方透传配置，缺省预算内精确补扫、超预算标记近似
    const adaptive: SearchAdaptiveOptions | undefined = narrowing.oversized
      ? {
          totalCount: narrowing.totalCount,
          refillBudget: optionalNonNegativeNumber(payload.refillBudget),
          allowApproximate: optionalBoolean(payload.allowApproximate),
          forceExact: optionalBoolean(payload.forceExact),
        }
      : undefined;
    const report = searchScoredFilesReport(searchPool, query, {
      limit,
      recentPaths,
      gitChangedPaths,
      resolveExactPath,
      adaptive,
    });
    // info 参考项目结果经渲染层前缀化；此处仅标注 isReference（rootKey 由渲染层拼）
    const items = report.items.map((it: ScoredFileItem) => ({
      path: it.path,
      label: it.label,
      description: it.description,
      recent: it.recent,
      gitChanged: it.gitChanged,
      labelHighlights: it.labelHighlights,
      descriptionHighlights: it.descriptionHighlights,
    }));
    // info 完整性元信息：approximate=采样可能漏命中，供调用方提示；truncated=命中数超过 limit
    return {
      ok: true,
      items,
      approximate: report.completeness === 'approximate',
      truncated: report.truncated,
      reason: report.reason,
      candidateCount: report.candidateCount,
      scoredCount: report.scoredCount,
      unscoredCount: report.unscoredCount,
    };
  },

  // info 文件索引状态：经适配层读取索引单例（ready=已挂载且非构建中）
  'workspaceFileIndex:status': ({ root }) => {
    const indexStatus = root ? getWorkspaceIndexStatus(root) : 'building';
    return { ok: true, ready: !!root && indexStatus === 'ready', status: indexStatus, root };
  },

  // info 工作区符号搜索（快速打开 @ 符号模式；轻量文本扫描，无 LSP 依赖）
  'workspace:searchSymbols': async ({ folders, args }) => {
    const query = asString(argAt(args, 0)).trim();
    // info 跨根搜索：主根 + 参考根全部参与（folders 为空 ⇔ 未挂载），无 query 直接空命中
    if (!query || folders.length === 0) {
      return { ok: true, hits: [] };
    }
    // info 逐根 await 顺序执行避免 LSP 并发压力；单根失败跳过不阻塞其他根
    const hits: Array<{ name: string; path: string; line: number; kind: string; highlights: HighlightRange[] }> = [];
    const seen = new Set<string>();
    for (const folder of folders) {
      if (hits.length >= MAX_SYMBOL_HITS) {
        break;
      }
      // info 策略：正则行扫描（栈 A 符号搜索退役后统一走文本扫描；覆盖全部语言）
      let rootHits: Array<{ name: string; path: string; line: number; kind: string; highlights: HighlightRange[] }> = [];
      {
        const regexHits = await searchSymbolsInWorkspace(
          folder.absPath,
          query,
          MAX_SYMBOL_HITS - hits.length,
        );
        rootHits = regexHits.map((it) => ({ ...it, highlights: highlightSubstringMatches(it.name, query) }));
      }
      // info 合并去重（键=根键+相对键+名称，统一走索引键适配层），跨根重复符号只保留首个命中
      for (const hit of rootHits) {
        if (hits.length >= MAX_SYMBOL_HITS) {
          break;
        }
        const key = `${workspaceIndexFileKey(folder.absPath, hit.path)}\u0000${hit.name}`;
        if (!seen.has(key)) {
          hits.push(hit);
          seen.add(key);
        }
      }
    }
    return { ok: true, hits };
  },
};
