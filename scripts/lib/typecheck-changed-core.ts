// typecheck-changed 的纯判定层：根据变更文件推导需要执行的 TS 编译单元
// 只做归类与升级决策，不接触进程调度；跨单元引用检测由外部注入，便于单测

// 编译单元标识：对应仓库根的两个独立 tsconfig
export type CompileUnit = 'main' | 'renderer';

// 单元归属分类结果：main 单元 / renderer 单元 / 双单元共享 / 与类型检查无关
export type FileScope = 'main' | 'renderer' | 'both' | 'unrelated';

// 编译单元到 tsconfig 文件的映射
export const PROJECT_BY_UNIT: Record<CompileUnit, string> = {
  main: 'tsconfig.main.json',
  renderer: 'tsconfig.renderer.json',
};

// 双单元顺序：固定 main 在前，保证输出与执行顺序可预期
export const UNIT_ORDER: readonly CompileUnit[] = ['main', 'renderer'] as const;

// 判定输入：git 变更文件（仓库相对路径，正斜杠）+ 跨单元引用检测回调
export interface DecideParams {
  // 变更文件列表（含新增/修改/删除，路径已归一为正斜杠）
  changedFiles: string[];
  // 检测 targetUnit 单元是否引用了 file；true=有引用 false=无引用 null=检测失败
  checkReference: (file: string, targetUnit: CompileUnit) => boolean | null;
}

// 判定输出：受影响单元集合 + 可审计的决策理由列表
export interface UnitDecision {
  // 受影响单元，顺序固定为 main 在前；空数组表示无需类型检查
  units: CompileUnit[];
  // 每条决策的人类可读说明，供 CLI 打印审计
  reasons: string[];
}

// TypeScript 源文件扩展名判定（含 .d.ts / .mts / .cts，不含样式与脚本文件）
const TS_FILE_RE = /\.(c|m)?tsx?$/;

/**
 * 判定单个变更文件的编译单元归属。
 * 规则优先级：扩展名 → 共享目录/声明文件 → 各自 src 子目录 → 其余无关。
 */
export function classifyFile(file: string): FileScope {
  const normalized = file.replace(/\\/g, '/');
  // 非 TypeScript 文件不进入任何编译单元
  if (!TS_FILE_RE.test(normalized)) return 'unrelated';
  // 根 typings.d.ts 与 shared/ 被两个 tsconfig 同时 include
  if (normalized === 'typings.d.ts' || normalized.startsWith('shared/')) return 'both';
  // src 下任意声明文件被两个 tsconfig 的 src/**/*.d.ts 同时 include
  if (normalized.startsWith('src/') && normalized.endsWith('.d.ts')) return 'both';
  // src/types/ 被两个 tsconfig 同时 include
  if (normalized.startsWith('src/types/')) return 'both';
  // src/main/ 仅归 main 单元
  if (normalized.startsWith('src/main/')) return 'main';
  // src/renderer/ 仅归 renderer 单元
  if (normalized.startsWith('src/renderer/')) return 'renderer';
  // 其余位置不在两个编译单元的 include 范围内
  return 'unrelated';
}

/**
 * 推导受影响的编译单元集合。
 * 只命中单侧时执行跨单元引用检测：发现对侧引用或检测失败均升级为双单元（保守优先）。
 */
export function decideUnits(params: DecideParams): UnitDecision {
  const { changedFiles, checkReference } = params;
  const reasons: string[] = [];
  // 已确定的单元集合
  const units = new Set<CompileUnit>();
  // 各单侧归属的文件，用于后续跨单元引用检测
  const ownFiles: Record<'main' | 'renderer', string[]> = { main: [], renderer: [] };
  // 是否已出现共享文件导致的双单元直判
  let forcedBoth = false;

  // 第一轮：逐文件归类
  for (const file of changedFiles) {
    const scope = classifyFile(file);
    if (scope === 'unrelated') continue;
    if (scope === 'both') {
      units.add('main');
      units.add('renderer');
      forcedBoth = true;
      reasons.push(`${file} 属于双单元共享范围`);
      continue;
    }
    units.add(scope);
    ownFiles[scope].push(file);
  }

  // 无任何受影响单元：直接返回空集合
  if (units.size === 0) {
    reasons.push('无受影响的 TypeScript 变更，跳过类型检查');
    return { units: [], reasons };
  }

  // 已双单元（共享文件或多侧同时变更）：无需再做引用检测
  if (!forcedBoth && units.size === 1) {
    const ownUnit: CompileUnit = units.has('main') ? 'main' : 'renderer';
    const otherUnit: CompileUnit = ownUnit === 'main' ? 'renderer' : 'main';
    // 第二轮：检测对侧单元是否引用了本侧变更文件
    for (const file of ownFiles[ownUnit]) {
      let hit: boolean | null;
      try {
        hit = checkReference(file, otherUnit);
      } catch {
        // 检测过程抛异常按失败处理，走保守双单元
        hit = null;
      }
      if (hit === true) {
        units.add(otherUnit);
        reasons.push(`${file} 被 ${otherUnit} 单元引用，升级为双单元`);
        break;
      }
      if (hit === null) {
        units.add(otherUnit);
        reasons.push(`${file} 跨单元引用检测失败，保守升级为双单元`);
        break;
      }
    }
    // 未升级时给出单侧结论，便于审计
    if (units.size === 1) {
      reasons.push(`改动均位于 ${ownUnit} 单元且无对侧引用，仅检查 ${ownUnit}`);
    }
  }

  // 按固定顺序输出单元集合
  const ordered = UNIT_ORDER.filter((unit) => units.has(unit));
  return { units: ordered, reasons };
}
