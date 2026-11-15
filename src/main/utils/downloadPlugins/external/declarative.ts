import type {
  BeforeCreatePluginEffects,
  BeforeCreatePluginRequest,
  DownloadPluginApi,
  DownloadPluginDefinition,
  DownloadPluginDeclarativeRule,
  DownloadPluginFilenameTemplateRule,
  DownloadPluginManifest,
} from '../types';
import { buildFilename } from './declarativeFilename';
import {
  compileMatch,
  isFtpUri,
  isHttpUri,
  matchUri,
  rewriteUri,
  type CompiledMatch,
  type CompiledUrlRewriteRule,
} from './ruleMatcher';

/** 单次规则执行时间上限 */
const MAX_RULE_EXECUTION_MS = 50;

/** 已编译文件名模板规则 */
interface CompiledFilenameTemplateRule {
  /** 规则标识 */
  id: string;
  /** 规则类型 */
  type: 'filenameTemplate';
  /** 可选匹配条件 */
  match?: CompiledMatch;
  /** 文件名模板 */
  template: string;
}

/** 已编译声明式规则 */
type CompiledRule = CompiledUrlRewriteRule | CompiledFilenameTemplateRule;

/** 编译 URL 重写规则 */
const compileUrlRewriteRule = (
  rule: Extract<DownloadPluginDeclarativeRule, { type: 'urlRewrite' }>,
): CompiledUrlRewriteRule => ({
  id: rule.id,
  type: 'urlRewrite',
  match: compileMatch(rule.match),
  replacement: rule.replacement.replace(/\/+$/, ''),
});

/** 编译文件名模板规则 */
const compileFilenameTemplateRule = (
  rule: DownloadPluginFilenameTemplateRule,
): CompiledFilenameTemplateRule => ({
  id: rule.id,
  type: 'filenameTemplate',
  match: rule.match ? compileMatch(rule.match) : undefined,
  template: rule.template,
});

/** 编译声明式规则 */
const compileRules = (
  rules: DownloadPluginDeclarativeRule[],
): CompiledRule[] =>
  rules.map((rule) => {
    if (rule.type === 'urlRewrite') {
      return compileUrlRewriteRule(rule);
    }
    return compileFilenameTemplateRule(rule);
  });

/** 保证执行时间未超限 */
const assertBudget = (startedAt: number): void => {
  if (Date.now() - startedAt > MAX_RULE_EXECUTION_MS) {
    throw new Error('声明式规则执行超时');
  }
};

/** 执行声明式规则 */
const runRules = (
  rules: CompiledRule[],
  context: BeforeCreatePluginRequest,
  api: DownloadPluginApi,
): BeforeCreatePluginEffects | void => {
  if (context.taskType !== 'uri' || context.uris.length === 0) {
    return;
  }
  const startedAt = Date.now();
  let uris = [...context.uris];
  let outs = context.outs ? [...context.outs] : undefined;
  let changed = false;

  rules.forEach((rule) => {
    if (rule.type === 'urlRewrite') {
      uris = uris.map((uri) => {
        assertBudget(startedAt);
        if (!isHttpUri(uri) && !isFtpUri(uri)) {
          return uri;
        }
        const next = rewriteUri(uri, rule);
        if (next !== uri) {
          changed = true;
        }
        return next;
      });
      return;
    }
    const nextOuts = uris.map((uri, index) => {
      assertBudget(startedAt);
      if (!isHttpUri(uri)) {
        return outs?.[index] ?? '';
      }
      if (rule.match && !matchUri(uri, rule.match)) {
        return outs?.[index] ?? '';
      }
      return buildFilename(uri, outs?.[index], rule.template);
    });
    const outsChanged = nextOuts.some(
      (item, index) => item !== (outs?.[index] ?? ''),
    );
    if (outsChanged) {
      changed = true;
      outs = nextOuts.some((item) => item !== '') ? nextOuts : undefined;
    }
  });

  if (!changed) {
    return;
  }
  api.capabilities.log?.info(
    `声明式规则已应用：${rules.map((rule) => rule.id).join(', ')}`,
  );
  return { uris, outs };
};

/** 构建外部声明式插件定义 */
export const buildDeclarativeDefinition = (
  manifest: DownloadPluginManifest,
): DownloadPluginDefinition => {
  const rules = compileRules(manifest.rules ?? []);
  return {
    manifest,
    beforeCreate: (context, api) => runRules(rules, context, api),
  };
};
