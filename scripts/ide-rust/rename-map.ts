/** 目标仓库地址，用于替换上游元数据中的悬空地址。 */
const PROJECT_URL = 'https://github.com/424490034/yuan-platform';

/** 标准 OpenMP 环境变量整名，属于外部契约，不参与品牌重命名。 */
const STANDARD_OPENMP_ENV_NAMES: readonly string[] = [
  'NUM_THREADS',
  'THREAD_LIMIT',
  'DISPLAY_ENV',
  'DYNAMIC',
  'NESTED',
  'MAX_ACTIVE_LEVELS',
  'PROC_BIND',
  'PLACES',
  'STACKSIZE',
  'WAIT_POLICY',
  'SCHEDULE',
  'TEAMS_THREAD_LIMIT',
  'DEFAULT_DEVICE',
  'DEBUG',
];

/** 标准 OpenMP 环境变量前缀族（`OMP_TARGET_*`、`OMP_TOOL_*`）。 */
const STANDARD_OPENMP_ENV_PREFIXES: readonly string[] = ['TARGET_', 'TOOL_'];

/** 标准 OpenMP 环境变量匹配片段：整名需完整匹配，前缀族匹配到标识符结束。 */
const STANDARD_OPENMP_ENV_PATTERN = [
  `(?:${[...STANDARD_OPENMP_ENV_NAMES].sort((a, b) => b.length - a.length).join('|')})(?![A-Za-z0-9_])`,
  `(?:${STANDARD_OPENMP_ENV_PREFIXES.join('|')})[A-Za-z0-9_]*`,
].join('|');

/**
 * 项目自有 `OMP_` 环境变量规则：负向后顾避免命中 `COMP_`/`SECCOMP_` 等词中片段，
 * 负向前瞻保留标准 OpenMP 环境变量名（如 `OMP_NUM_THREADS`）。
 */
const PROJECT_OMP_ENV_RULE = new RegExp(
  `(?<![A-Za-z0-9_])OMP_(?!${STANDARD_OPENMP_ENV_PATTERN})`,
  'g',
);

/** 项目自有 `OMP_` 环境变量禁用模式（无全局标志，供门禁扫描复用）。 */
const PROJECT_OMP_ENV_TERM = new RegExp(PROJECT_OMP_ENV_RULE.source);

/**
 * 有序重命名规则，先匹配长标识，再处理整词标识。
 * 顺序不可随意调整：`omp-`/`omp_`/`OMP_`/`__omp`/`.omp` 必须先于整词 `omp`，
 * 避免整词规则吞掉仍带前后缀的复合标识。
 */
const RULES: ReadonlyArray<readonly [RegExp, string]> = [
  [/@oh-my-pi\/pi-natives-(\w+)/g, '@yuna-platform/ide-natives-$1'],
  [/@oh-my-pi\/pi-natives/g, '@yuna-platform/ide-natives'],
  [/@oh-my-pi\/([a-zA-Z0-9._-]+)/g, '@yuna-platform/$1'],
  [/PI_NATIVES_VERSION_STAMP/g, 'YUNA_NATIVES_VERSION_STAMP'],
  [/PI_CODING_AGENT_DIR/g, 'YUNA_CODING_AGENT_DIR'],
  [/PI_COMPILED/g, 'YUNA_COMPILED'],
  [/__piNatives/g, '__yunaNatives'],
  [/PI_NATIVES_/g, 'YUNA_IDE_NATIVES_'],
  [/PiNatives/g, 'IdeNatives'],
  [/__omp/g, '__yuna'],
  [/pi_natives/g, 'yuna_natives'],
  [/pi-natives/g, 'ide-natives'],
  [/pi-utils/g, 'yuna-utils'],
  [/omp-natives/g, 'yuna-ide-natives'],
  [/\bomp-/g, 'yuna-'],
  [/\bomp_/g, 'yuna_'],
  [PROJECT_OMP_ENV_RULE, 'YUNA_'],
  [/\.omp/g, '.yuna'],
  [/\bomp\b/g, 'yuna'],
  [/\bOMP\b/g, 'YUNA'],
];

/** 应用机械重命名。 */
export function applyRename(text: string): string {
  return RULES.reduce((result, [pattern, replacement]) => result.replace(pattern, replacement), text);
}

/** 清理首页、仓库、作者与上游溯源标识。 */
export function sanitizeMetadata(text: string): string {
  return text
    .replace(
      /Ported from Stencil's `stencil-hpatch` crate[\s\S]*?next to this module\./gi,
      'The format decoder derives from `HDiffPatch` v5.1.3 (MIT); its notice is retained in `LICENSE.HDiffPatch` next to this module.',
    )
    .replace(/can1357\/oh-my-pi/gi, '424490034/yuan-platform')
    .replace(/github\.com\/stencil-hq\/[A-Za-z0-9_.-]+/gi, 'github.com/424490034/yuan-platform')
    .replace(/github\.com\/stencil-hq/gi, 'github.com/424490034/yuan-platform')
    .replace(/https?:\/\/omp\.sh\/?/gi, PROJECT_URL)
    .replace(/https?:\/\/stencil\.so\/?/gi, PROJECT_URL)
    .replace(/\bstencil-hq\b/gi, 'yuan-platform')
    .replace(/\bstencil-hpatch\b/gi, 'yuan-platform')
    .replace(/\bstencil_hpatch\b/gi, 'hpatch')
    .replace(/`stencil\/crates\/highlight\/src\/syntaxes`/gi, '`shared syntax set`')
    .replace(/\bstencil\.so\b/gi, 'yuan-platform')
    .replace(/Stencil Labs,\s*Inc\./gi, 'yuan-platform')
    .replace(/\bStencil's\b/gi, 'the')
    .replace(/\bomp's\b/gi, "the host's")
    .replace(/\bpi's\b/gi, 'the')
    .replace(/oh-my-pi/gi, 'yuan-platform')
    .replace(/\bomp\.sh\b/gi, 'yuan-platform');
}

/** 源文件禁止出现的上游标识，许可证、notices 与生成数据单独跳过。 */
export const FORBIDDEN_SOURCE_TERMS: readonly RegExp[] = [
  /@oh-my-pi\//,
  /\bpi_natives\b/,
  /\bpi-natives\b/,
  /Stencil Labs/i,
  /omp\.sh/i,
  /__omp/,
  PROJECT_OMP_ENV_TERM,
  /\.omp/,
  /PI_COMPILED/,
  /PI_CODING_AGENT_DIR/,
  /\bomp\b/,
  /\bOMP\b/,
];
