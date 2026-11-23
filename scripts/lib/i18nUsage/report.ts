import type { DynamicUsage, StaticUsage, UsageAnalysis } from './types';

/** 文本比较器 */
const compareText = (left: string, right: string): number =>
  left < right ? -1 : left > right ? 1 : 0;

/**
 * 生成可读 key 代码片段
 * @param value 原始文本
 * @returns 代码片段
 */
const formatCode = (value: string): string => `\`${value.replace(/`/g, '\\`')}\``;

/**
 * 转义表格单元格
 * @param value 原始文本
 * @returns 表格单元格
 */
const escapeCell = (value: string): string =>
  value.replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');

/**
 * 判断 localized 未登记值是否技术值
 * @param value 字面量
 * @returns 是否技术值
 */
export const isTechnicalLocalizedValue = (value: string): boolean => {
  const trimmed = value.trim();
  if (trimmed === '') {
    return true;
  }
  if (/[\u3400-\u9fff]/.test(trimmed)) {
    return false;
  }
  if (/\s/.test(trimmed) || /^[A-Z]/.test(trimmed) || /[.!?]$/.test(trimmed)) {
    return false;
  }
  return true;
};

/**
 * 格式化候选 key 列表
 * @param candidates 候选 key
 * @param limit 展示上限
 * @returns 格式化文本
 */
const formatCandidates = (candidates: string[], limit = 12): string => {
  const shown = candidates.slice(0, limit).map(formatCode).join('、');
  return candidates.length > limit ? `${shown} 等 ${candidates.length} 个` : shown;
};

/**
 * 计算覆盖率文本
 * @param numerator 分子
 * @param denominator 分母
 * @returns 百分比文本
 */
const formatPercent = (numerator: number, denominator: number): string =>
  denominator === 0 ? '0.0%' : `${((numerator / denominator) * 100).toFixed(1)}%`;

/**
 * 提取 key 分组前缀
 * @param key 字典 key
 * @returns 分组前缀
 */
export const getKeyPrefix = (key: string): string => {
  const trimmed = key.trim();
  const colonIndex = trimmed.indexOf(':');
  if (colonIndex > 0 && colonIndex <= 24 && !/\s/.test(trimmed.slice(0, colonIndex))) {
    return trimmed.slice(0, colonIndex);
  }
  const match = trimmed.match(/[A-Za-z][A-Za-z0-9_-]*/);
  return match ? match[0] : '(symbol)';
};

/**
 * 根据文件路径推导模块名
 * @param relativePath 文件相对路径
 * @returns 模块名
 */
export const getModuleName = (relativePath: string): string => {
  if (relativePath.includes('/shared/download/')) {
    return 'shared/download';
  }
  const marker = 'features/downloadFiles/';
  const markerIndex = relativePath.indexOf(marker);
  const scoped =
    markerIndex >= 0 ? relativePath.slice(markerIndex + marker.length) : relativePath;
  const segments = scoped.split('/');
  if (segments[0] === 'pages' || segments[0] === 'components') {
    return segments.length > 2 && !segments[1].includes('.')
      ? segments.slice(0, 2).join('/')
      : segments[0];
  }
  return segments.length > 1 ? segments[0] : '(root)';
};

/**
 * 按 key 汇总静态使用
 * @param usages 静态使用记录
 * @returns 汇总结果
 */
const summarizeStaticUsages = (usages: StaticUsage[]): Map<string, StaticUsage[]> => {
  const summary = new Map<string, StaticUsage[]>();
  for (const usage of usages) {
    const records = summary.get(usage.key) ?? [];
    records.push(usage);
    summary.set(usage.key, records);
  }
  return summary;
};

/**
 * 生成表格表头分隔线
 * @param columns 列数
 * @returns 分隔线
 */
const tableDivider = (columns: number): string => `| ${Array(columns).fill('---').join(' | ')} |`;

/**
 * 构建报告
 * @param analysis 使用率分析结果
 * @returns Markdown 报告
 */
export const buildReport = (analysis: UsageAnalysis): string => {
  const dictionarySet = new Set(analysis.dictionaryKeys);
  const dictionaryKeys = [...analysis.dictionaryKeys].sort(compareText);
  const staticByKey = summarizeStaticUsages(
    analysis.staticUsages.filter((usage) => dictionarySet.has(usage.key)),
  );
  const staticKeys = new Set(staticByKey.keys());
  const productionKeys = new Set(
    analysis.staticUsages
      .filter((usage) => !usage.isTest && dictionarySet.has(usage.key))
      .map((usage) => usage.key),
  );
  const testKeys = new Set(
    analysis.staticUsages
      .filter((usage) => usage.isTest && dictionarySet.has(usage.key))
      .map((usage) => usage.key),
  );
  const registeredKeys = new Set(
    analysis.registeredUsages
      .map((usage) => usage.key)
      .filter((key) => dictionarySet.has(key)),
  );
  const strongCandidates = new Set(
    analysis.dynamicUsages
      .filter((usage) => usage.confidence === 'strong')
      .flatMap((usage) => usage.candidates)
      .filter((key) => dictionarySet.has(key)),
  );
  const weakCandidates = new Set(
    analysis.dynamicUsages
      .filter((usage) => usage.confidence === 'weak')
      .flatMap((usage) => usage.candidates)
      .filter((key) => dictionarySet.has(key)),
  );
  const literalEvidence = new Set(
    [...analysis.sourceLiterals].filter((value) => dictionarySet.has(value)),
  );
  const unusedKeys = dictionaryKeys.filter((key) => !staticKeys.has(key));
  const unusedNoEvidence: string[] = [];
  const unusedWithEvidence: string[] = [];
  for (const key of unusedKeys) {
    const hasEvidence =
      strongCandidates.has(key) || weakCandidates.has(key) || literalEvidence.has(key);
    if (hasEvidence) {
      unusedWithEvidence.push(key);
    } else {
      unusedNoEvidence.push(key);
    }
  }
  const coveredByStrong = new Set<string>([...staticKeys, ...strongCandidates]);
  const coveredByWeak = new Set<string>([...coveredByStrong, ...weakCandidates]);
  const coveredByLiteral = new Set<string>([...coveredByWeak, ...literalEvidence]);
  const lines: string[] = [];

  lines.push('# Download Files i18n Key Usage Report', '');
  lines.push(
    '> 本报告由 `pnpm run i18n:usage` 生成，内容稳定可复现，请勿手工编辑。',
    '> 生成脚本：`scripts/i18n-usage.ts`。',
    '> 字典：`src/renderer/src/features/downloadFiles/i18n/messages.zh-CN.ts`。',
    '> 扫描范围：`src/renderer/**/*.ts`、`src/renderer/**/*.tsx`。',
    '> 补充登记：`src/shared/download/commandCatalog.ts` 中经 `t(command.title)`、`t(command.description)` 渲染的标题与描述。',
    '> 本文档只提供使用率证据，不修改字典，也不直接删除 key。',
    '',
  );

  lines.push('## 1. 命令与口径', '');
  lines.push('```bash', 'pnpm run i18n:usage', '```', '');
  lines.push(
    '- 静态使用：`t("...")`、`t(\'...\')`、`localized({ "...": ... })`、`localized([...])` 中可静态确定的字符串 key。',
    '- 动态使用：模板字符串、变量、对象索引、属性访问等；可解析本地/导入常量表的标为强候选，属性访问启发式标为弱候选，其余列为待人工确认。',
    '- 测试代码计入静态引用，但在统计表中单独列出；测试引用 key 同样不能直接删除。',
    '- 普通字符串、样式文本和注释不计入静态使用，仅作为“源码同文字面量证据”。',
    '',
  );

  lines.push('## 2. 覆盖率统计', '');
  lines.push('| 指标 | 数量 | 占字典比例 |');
  lines.push(tableDivider(3));
  lines.push(`| 字典 key 总数 | ${dictionaryKeys.length} | 100.0% |`);
  lines.push(
    `| 静态引用 key（生产代码） | ${productionKeys.size} | ${formatPercent(productionKeys.size, dictionaryKeys.length)} |`,
  );
  lines.push(
    `| 静态引用 key（测试代码） | ${testKeys.size} | ${formatPercent(testKeys.size, dictionaryKeys.length)} |`,
  );
  lines.push(
    `| 静态引用 key（合计去重） | ${staticKeys.size} | ${formatPercent(staticKeys.size, dictionaryKeys.length)} |`,
  );
  lines.push(
    `| 补充登记 key（外部常量） | ${registeredKeys.size} | ${formatPercent(registeredKeys.size, dictionaryKeys.length)} |`,
  );
  lines.push(
    `| 动态强候选 key | ${strongCandidates.size} | ${formatPercent(strongCandidates.size, dictionaryKeys.length)} |`,
  );
  lines.push(
    `| 动态弱候选 key | ${weakCandidates.size} | ${formatPercent(weakCandidates.size, dictionaryKeys.length)} |`,
  );
  lines.push(
    `| 源码同文字面量证据 key | ${literalEvidence.size} | ${formatPercent(literalEvidence.size, dictionaryKeys.length)} |`,
  );
  lines.push(
    `| 未使用 key（静态视角） | ${unusedKeys.length} | ${formatPercent(unusedKeys.length, dictionaryKeys.length)} |`,
  );
  lines.push(
    `| 未使用且无任何证据 key | ${unusedNoEvidence.length} | ${formatPercent(unusedNoEvidence.length, dictionaryKeys.length)} |`,
  );
  lines.push(
    `| 覆盖率（静态） | - | ${formatPercent(staticKeys.size, dictionaryKeys.length)} |`,
  );
  lines.push(
    `| 覆盖率（静态+动态强候选） | - | ${formatPercent(coveredByStrong.size, dictionaryKeys.length)} |`,
  );
  lines.push(
    `| 覆盖率（静态+动态弱候选） | - | ${formatPercent(coveredByWeak.size, dictionaryKeys.length)} |`,
  );
  lines.push(
    `| 覆盖率（含源码字面量证据） | - | ${formatPercent(coveredByLiteral.size, dictionaryKeys.length)} |`,
  );
  lines.push('');
  lines.push(
    `- 扫描文件：生产 ${analysis.fileCount} 个，测试 ${analysis.testFileCount} 个。`,
    `- t/localized 调用点：${analysis.apiCallCount} 个。`,
    `- 字典重复 key：${analysis.duplicateKeys.length} 个${analysis.duplicateKeys.length > 0 ? `（${analysis.duplicateKeys.map(formatCode).join('、')}）` : ''}。`,
    '',
  );

  lines.push('## 3. 动态 / 待人工确认用法', '');
  if (analysis.dynamicUsages.length === 0) {
    lines.push('未发现动态 key 用法。', '');
  } else {
    lines.push('| 位置 | API | 表达式 | 分类 | 证据 | 候选 key |');
    lines.push(tableDivider(6));
    const sortedDynamic = [...analysis.dynamicUsages].sort(
      (left, right) =>
        compareText(left.file, right.file) ||
        left.line - right.line ||
        left.column - right.column,
    );
    for (const usage of sortedDynamic) {
      lines.push(
        `| ${escapeCell(`${usage.file}:${usage.line}`)} | ${usage.api} | ${escapeCell(formatCode(usage.expression))} | ${escapeCell(usage.classification)} | ${usage.confidence} | ${usage.candidates.length > 0 ? escapeCell(formatCandidates(usage.candidates)) : '-'} |`,
      );
    }
    lines.push('');
  }

  if (analysis.registeredUsages.length > 0) {
    lines.push('### 补充登记的外部常量 key', '');
    lines.push(
      '以下 key 由外部常量定义，但在渲染层通过 `t()` 输出，静态扫描主流程无法直接识别，已按来源补充登记。',
      '',
    );
    lines.push('| 来源 | key |');
    lines.push(tableDivider(2));
    const sortedRegistered = [...analysis.registeredUsages].sort(
      (left, right) =>
        compareText(left.file, right.file) ||
        left.line - right.line ||
        compareText(left.key, right.key),
    );
    for (const usage of sortedRegistered) {
      lines.push(`| ${escapeCell(`${usage.file}:${usage.line}`)} | ${escapeCell(formatCode(usage.key))} |`);
    }
    lines.push('');
  }

  lines.push('## 4. 未登记字面量', '');
  const sortByLocation = <T extends { file: string; line: number; column: number }>(
    items: T[],
  ): T[] =>
    [...items].sort(
      (left, right) =>
        compareText(left.file, right.file) ||
        left.line - right.line ||
        left.column - right.column,
    );
  const tUnregistered = analysis.unregisteredLiterals.filter((literal) => literal.api === 't');
  const localizedUnregistered = analysis.unregisteredLiterals.filter(
    (literal) => literal.api === 'localized',
  );
  const localizedUiValues = localizedUnregistered.filter(
    (literal) => !isTechnicalLocalizedValue(literal.value),
  );
  const localizedTechnicalValues = localizedUnregistered.filter((literal) =>
    isTechnicalLocalizedValue(literal.value),
  );
  if (analysis.unregisteredLiterals.length === 0) {
    lines.push('未发现未登记字面量。', '');
  } else {
    lines.push(
      '`t()` 的字面量未登记通常意味着 key 拼写错误或字典缺项；`localized()` 的未登记值可能是枚举/ID/语言码等技术值，需人工判断是否需要登记。',
      '',
    );
    if (tUnregistered.length > 0) {
      lines.push(`### 4.1 t() 未登记字面量（${tUnregistered.length}）`, '');
      lines.push('| 位置 | 字面量 | 测试 |');
      lines.push(tableDivider(3));
      for (const literal of sortByLocation(tUnregistered)) {
        lines.push(
          `| ${escapeCell(`${literal.file}:${literal.line}`)} | ${escapeCell(formatCode(literal.value))} | ${literal.isTest ? '是' : '否'} |`,
        );
      }
      lines.push('');
    }
    if (localizedUiValues.length > 0) {
      lines.push(`### 4.2 localized() 未登记 UI 文案（${localizedUiValues.length}）`, '');
      lines.push('| 位置 | 字面量 | 测试 |');
      lines.push(tableDivider(3));
      for (const literal of sortByLocation(localizedUiValues)) {
        lines.push(
          `| ${escapeCell(`${literal.file}:${literal.line}`)} | ${escapeCell(formatCode(literal.value))} | ${literal.isTest ? '是' : '否'} |`,
        );
      }
      lines.push('');
    }
    if (localizedTechnicalValues.length > 0) {
      const technicalCounts = new Map<string, number>();
      for (const literal of localizedTechnicalValues) {
        technicalCounts.set(literal.value, (technicalCounts.get(literal.value) ?? 0) + 1);
      }
      lines.push(
        `### 4.3 localized() 未登记技术值（${localizedTechnicalValues.length} 个引用点，${technicalCounts.size} 个唯一值）`,
        '',
      );
      lines.push(
        '以下值通常是枚举、ID、路径或语言码，`localized()` 会原样回退；默认不视为字典缺项，需人工判断。',
        '',
        '<details>',
        `<summary>展开查看 ${technicalCounts.size} 个技术值</summary>`,
        '',
      );
      for (const value of [...technicalCounts.keys()].sort(compareText)) {
        lines.push(`- ${formatCode(value)}（${technicalCounts.get(value) ?? 0} 次）`);
      }
      lines.push('', '</details>', '');
    }
  }

  lines.push('## 5. 未使用 key（按前缀分组）', '');
  lines.push(
    `静态视角下未被引用 ${unusedKeys.length} 个 key；其中无任何动态/字符串证据 ${unusedNoEvidence.length} 个。`,
    '',
  );
  const renderKeyGroups = (keys: string[], emptyText: string): void => {
    if (keys.length === 0) {
      lines.push(emptyText, '');
      return;
    }
    const groups = new Map<string, string[]>();
    for (const key of keys) {
      const prefix = getKeyPrefix(key);
      const group = groups.get(prefix) ?? [];
      group.push(key);
      groups.set(prefix, group);
    }
    for (const prefix of [...groups.keys()].sort(compareText)) {
      const group = groups.get(prefix) ?? [];
      lines.push(`#### ${formatCode(prefix)}（${group.length}）`, '');
      for (const key of group.sort(compareText)) {
        const tags: string[] = [];
        if (strongCandidates.has(key)) {
          tags.push('动态强候选');
        }
        if (weakCandidates.has(key)) {
          tags.push('动态弱候选');
        }
        if (literalEvidence.has(key)) {
          tags.push('源码同文字面量');
        }
        lines.push(`- ${formatCode(key)}${tags.length > 0 ? `（${tags.join('、')}）` : ''}`);
      }
      lines.push('');
    }
  };
  lines.push('### 5.1 未使用且无任何动态/字符串证据', '');
  renderKeyGroups(unusedNoEvidence, '没有无证据的未使用 key。');
  lines.push('### 5.2 未使用但存在动态/字符串证据', '');
  renderKeyGroups(unusedWithEvidence, '没有带证据的未使用 key。');

  lines.push('## 6. 静态使用模块分布', '');
  const moduleKeys = new Map<string, Set<string>>();
  const moduleCounts = new Map<string, number>();
  for (const usage of analysis.staticUsages) {
    if (!dictionarySet.has(usage.key)) {
      continue;
    }
    const moduleName = getModuleName(usage.file);
    const keys = moduleKeys.get(moduleName) ?? new Set<string>();
    keys.add(usage.key);
    moduleKeys.set(moduleName, keys);
    moduleCounts.set(moduleName, (moduleCounts.get(moduleName) ?? 0) + 1);
  }
  if (moduleKeys.size === 0) {
    lines.push('没有静态使用记录。', '');
  } else {
    lines.push('| 模块 | 引用 key 数 | 引用点 |');
    lines.push(tableDivider(3));
    for (const moduleName of [...moduleKeys.keys()].sort(compareText)) {
      lines.push(
        `| ${escapeCell(moduleName)} | ${moduleKeys.get(moduleName)?.size ?? 0} | ${moduleCounts.get(moduleName) ?? 0} |`,
      );
    }
    lines.push('');
  }

  lines.push('## 7. 风险说明', '');
  lines.push(
    '- 静态扫描无法覆盖运行时拼接 key、后端下发 key、数据驱动标签等场景；“未使用”不等于“可安全删除”。',
    '- `localized()` 会翻译对象中的全部字符串值，部分枚举/技术值不在字典中属于预期行为，不应仅凭未登记字面量删除或新增 key。',
    '- 测试代码引用的 key 同样计入静态使用；删除仅在测试中出现的 key 仍可能导致测试失败。',
    '- 动态强候选来自本地/导入常量表，弱候选来自属性名启发式，两者都存在误报可能；清理前必须人工核对。',
    '- 源码同文字面量证据只表示 key 以普通字符串出现，不能证明运行时一定调用 `t()`。',
    '',
  );

  lines.push('## 8. 仍缺的清理动作', '');
  lines.push(
    `1. 人工复核 \`5.1\` 中 ${unusedNoEvidence.length} 个无证据 key：先在 \`src/renderer\`、\`src/server/web\` 和文档中全文检索 key 文本，确认无运行时数据或模板拼接后再进入删除评审。`,
    `2. 逐条处理 \`3\` 中 ${analysis.dynamicUsages.filter((usage) => usage.confidence === 'manual').length} 个待人工确认动态用法：能改为显式 key 的改为显式 key，能收敛到常量表的补充类型约束，并重新运行本报告。`,
    `3. 处理 \`4\` 中 ${analysis.unregisteredLiterals.filter((literal) => literal.api === 't' && !literal.isTest).length} 个生产 \`t()\` 未登记字面量，确认是补字典还是修正调用。`,
    '4. 清理候选明确后，按前缀分组分批删除，并确认 `messages.en.ts` 的自动派生仍正常；每批删除后重新运行 `pnpm run i18n:usage`，确认覆盖率与未使用清单稳定。',
    '5. 不要依据本报告直接批量删除字典 key；删除或重命名后必须重新运行本报告，确认覆盖率与未使用清单稳定。',
    '',
  );

  return lines.join('\n');
};
