/**
 * findIndexCore — find 级联的词法先验索引
 *
 * 词法先验统一口径：一次 rg 扫描统计每个文件内各关键词出现次数，
 * 供 IDF 权重与文件级先验排序使用；只记录命中行，内存与命中规模成正比。
 */

import path from 'node:path';

import type { SearchSettings } from '../../../../../../shared/ide/searchSettings';
import { toMaxFileSizeBytes } from '../../../../../../shared/ide/searchSettings';
import { runRgSearchStreaming } from '../../../../nodeServer/server/ideAsync/searchRgCore';
import { resolveAiRetrievalScope } from '../tools/aiRetrievalScopeCore';
import { GREP_RG_MAX_FILES_SCANNED } from '../tools/grepRgArgsCore';
import { countOccurrences } from '../tools/findCore';
import { escapeRegexLiteral } from './findTextCore';

/** 词法索引 */
export interface FindLexicalIndex {
	/** 小写关键词（按 perFileKw 向量顺序） */
	keywords: string[];
	/** 相对路径 → 各关键词出现次数 */
	perFileKw: Map<string, number[]>;
	/** 参与扫描的文件数（含超限文件） */
	filesScanned: number;
}

/** rg 单次扫描的行上限（护栏） */
const FIND_SCAN_LINE_CAP = 200_000;

/**
 * 一次 rg 扫描统计关键词计数
 * @param root 工作区根
 * @param rawKeywords 关键词（大小写不敏感）
 * @param settings 用户搜索设置
 * @param signal 取消信号
 */
export async function grepIndex(
	root: string,
	rawKeywords: readonly string[],
	settings: SearchSettings,
	signal?: AbortSignal,
): Promise<FindLexicalIndex> {
	const keywords = rawKeywords.map((keyword) => keyword.toLowerCase()).filter((keyword) => keyword.length > 0);
	const index: FindLexicalIndex = { keywords, perFileKw: new Map(), filesScanned: 0 };
	if (keywords.length === 0) {
		return index;
	}
	const scope = resolveAiRetrievalScope(settings);
	const pattern = keywords.map(escapeRegexLiteral).join('|');
	const perFileKw = index.perFileKw;
	const result = await runRgSearchStreaming(
		{
			directory: root,
			query: pattern,
			isRegex: true,
			matchCase: false,
			smartCase: false,
			includeHidden: scope.includeHidden,
			respectGitIgnore: scope.respectGitIgnore,
			respectGlobalIgnore: scope.respectGlobalIgnore,
			respectParentIgnore: scope.respectParentIgnore,
			followSymlinks: scope.followSymlinks,
			encoding: scope.encoding,
			exclude: scope.exclude,
			maxFileSize: toMaxFileSizeBytes(scope.maxFileSizeMb),
			maxResults: FIND_SCAN_LINE_CAP,
			maxFilesScanned: GREP_RG_MAX_FILES_SCANNED,
		},
		(event) => {
			if (event.type !== 'match') {
				return;
			}
			const rel = path.relative(root, event.match.filePath).replace(/\\/g, '/');
			if (!rel || rel.startsWith('..')) {
				return;
			}
			let counts = perFileKw.get(rel);
			if (!counts) {
				counts = Array.from({ length: keywords.length }, () => 0);
				perFileKw.set(rel, counts);
			}
			const line = event.match.preview.toLowerCase();
			for (let indexKey = 0; indexKey < keywords.length; indexKey += 1) {
				counts[indexKey] = (counts[indexKey] ?? 0) + countOccurrences(line, keywords[indexKey] ?? '');
			}
		},
		signal,
	);
	index.filesScanned = result.stats.filesScanned;
	return index;
}

