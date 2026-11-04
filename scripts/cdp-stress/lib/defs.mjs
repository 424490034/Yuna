/**
 * 用例定义辅助与静态校验：Wave/用例元数据构造、H-PAIR-COVERAGE 静态配对校验、波次计数核对
 */

/** 各 Wave 计划用例数（与计划文档第九节批次表一致，漂移即启动失败） */
export const EXPECTED_WAVE_COUNTS = {
  W00: 4, W01: 29, W02: 14, W03: 28, W04: 16, W05: 10, W06: 6, W07: 6, W08: 6,
  W09: 4, W10: 8, W11: 7, W12: 10, W13: 7, W14: 5, W15: 5, W16: 5, W17: 10,
  W18: 8, W19: 8, W20: 12, W21: 8, W22: 10,
  W23: 3, W24: 4,
};

/** 计划用例总数 */
export const EXPECTED_TOTAL = 233;

/** 计划 F 孪生数（第八节合计） */
export const EXPECTED_TWIN_COUNT = 30;

/** 构造 EXPLICIT 用例（点名式输入） */
export function ex(id, pair, spec) {
  return { id, input: 'EXPLICIT', pair, ...spec };
}

/** 构造 FUZZY 用例（模糊意图输入） */
export function fz(id, spec) {
  return { id, input: 'FUZZY', ...spec };
}

/** 豁免配对（理由必填，供报告展示） */
export function exemptPair(reason) {
  return { exempt: reason };
}

/** 指定 F 孪生（twinId 必须在同 Wave 存在） */
export function twinPair(twinId) {
  return { twin: twinId };
}

/** 天然对照（对照用例非 F 后缀，如 W12-C02 兼任 W12-C01） */
export function naturalPair(caseId) {
  return { natural: caseId };
}

/**
 * 稳定哈希取模（孪生锚点 1/3 抽样：抽中执行锚点三件套，其余仅验证路由）
 * @param {string} str 输入串（caseId）
 * @param {number} mod 模数
 * @returns [0, mod) 的整数
 */
export function hashMod(str, mod) {
  let h = 5381;
  for (let i = 0; i < str.length; i += 1) {
    h = ((h << 5) + h + str.charCodeAt(i)) >>> 0;
  }
  return h % mod;
}

/**
 * 静态配对校验（H-PAIR-COVERAGE）+ 波次计数核对
 * @param {Array} waves 已加载的 wave 模块数组（{ wave, cases }）
 * @returns { ok, errors[] } 校验结果
 */
export function assertCoverage(waves) {
  const errors = [];
  const byId = new Map();
  for (const w of waves) {
    for (const c of w.cases) {
      if (byId.has(c.id)) {
        errors.push(`用例 id 重复: ${c.id}`);
      }
      byId.set(c.id, { ...c, wave: w.wave });
    }
  }

  // info 波次计数与总数核对（同 Wave 可拆多文件，按 wave id 聚合）
  const grouped = new Map();
  for (const w of waves) {
    if (!grouped.has(w.wave)) {
      grouped.set(w.wave, []);
    }
    grouped.get(w.wave).push(...w.cases);
  }
  let total = 0;
  let twinCount = 0;
  for (const [waveId, cases] of grouped) {
    const expected = EXPECTED_WAVE_COUNTS[waveId];
    if (expected === undefined) {
      errors.push(`未知 Wave: ${waveId}（计划中无此波次）`);
    } else if (cases.length !== expected) {
      errors.push(`${waveId} 用例数不符: 实际 ${cases.length} / 计划 ${expected}`);
    }
    total += cases.length;
    twinCount += cases.filter((c) => c.id.endsWith('F')).length;
  }
  if (total !== EXPECTED_TOTAL) {
    errors.push(`总用例数不符: 实际 ${total} / 计划 ${EXPECTED_TOTAL}`);
  }
  if (twinCount !== EXPECTED_TWIN_COUNT) {
    errors.push(`F 孪生数不符: 实际 ${twinCount} / 计划 ${EXPECTED_TWIN_COUNT}`);
  }

  for (const c of byId.values()) {
    // info F 孪生必须指向存在的 EXPLICIT 本体，且本体反向声明该孪生
    if (c.id.endsWith('F')) {
      const baseId = c.id.slice(0, -1);
      const base = byId.get(baseId);
      if (!base) {
        errors.push(`${c.id} 孪生缺少本体 ${baseId}`);
      } else if (base.input !== 'EXPLICIT') {
        errors.push(`${c.id} 孪生的本体 ${baseId} 非 EXPLICIT`);
      } else if (!c.twinOf) {
        errors.push(`${c.id} 缺少 twinOf 声明`);
      } else if (c.twinOf !== baseId) {
        errors.push(`${c.id} twinOf=${c.twinOf} 与本体 ${baseId} 不一致`);
      } else if (base.pair?.twin !== c.id) {
        errors.push(`本体 ${baseId} 未反向声明孪生 ${c.id}`);
      }
      continue;
    }
    // info EXPLICIT 必须声明配对方式
    if (c.input === 'EXPLICIT') {
      if (!c.pair) {
        errors.push(`${c.id} 为 EXPLICIT 但未声明 pair（twin/natural/exempt）`);
      } else if (c.pair.exempt !== undefined) {
        if (typeof c.pair.exempt !== 'string' || c.pair.exempt.length === 0) {
          errors.push(`${c.id} 豁免配对缺少理由`);
        }
      } else if (c.pair.twin) {
        const twin = byId.get(c.pair.twin);
        if (!twin) {
          errors.push(`${c.id} 声明的孪生 ${c.pair.twin} 不存在`);
        } else if (twin.twinOf !== c.id) {
          errors.push(`${c.id} 与孪生 ${c.pair.twin} 的指向不一致（twinOf=${twin.twinOf ?? '未声明'}）`);
        }
      } else if (c.pair.natural) {
        const natural = byId.get(c.pair.natural);
        if (!natural) {
          errors.push(`${c.id} 声明的天然对照 ${c.pair.natural} 不存在`);
        } else if (natural.input !== 'FUZZY') {
          errors.push(`${c.id} 天然对照 ${c.pair.natural} 非 FUZZY`);
        } else if (natural.twinOf !== c.id) {
          errors.push(`${c.id} 天然对照 ${c.pair.natural} 未反向声明 twinOf`);
        }
      } else {
        errors.push(`${c.id} pair 声明无法识别: ${JSON.stringify(c.pair)}`);
      }
    }
    // info 天然对照方（非 F 后缀 FUZZY）：允许单向 twinOf（兼任对照，本体可指向 F 孪生）
    if (!c.id.endsWith('F') && c.twinOf) {
      const target = byId.get(c.twinOf);
      if (!target) {
        errors.push(`${c.id} twinOf=${c.twinOf} 目标不存在`);
      } else if (target.input !== 'EXPLICIT') {
        errors.push(`${c.id} twinOf=${c.twinOf} 目标非 EXPLICIT`);
      }
    }
  }

  // info 显式 natural 配对数（W12-C01/C03 + W13-C03）
  const naturalCount = [...byId.values()].filter((c) => c.pair?.natural).length;
  if (naturalCount !== 3) {
    errors.push(`显式 natural 配对数不符: 实际 ${naturalCount} / 计划 3（W12-C01、W12-C03、W13-C03）`);
  }
  // info twinOf 总数 = 30 个 F 孪生 + 7 处天然对照（W04-C08/C09/C10、W12-C02/C04、W13-C07、W21-C08）
  const twinOfCount = [...byId.values()].filter((c) => c.twinOf).length;
  if (twinOfCount !== 37) {
    errors.push(`twinOf 总数不符: 实际 ${twinOfCount} / 计划 37（30 F + 7 天然）`);
  }

  return { ok: errors.length === 0, errors };
}
