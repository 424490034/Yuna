import {
  PHASE7_DOMAINS,
  PHASE7_RESIDUALS,
  PHASE7_UNITS,
  validateManifest,
  validateManifestData,
} from '../manifest';

/** 构造带重复单元的清单。 */
function withDuplicateUnit() {
  return [...PHASE7_UNITS, PHASE7_UNITS[0]];
}

/** 构造带未知残余引用的清单。 */
function withUnknownResidual() {
  return PHASE7_UNITS.map((unit, index) =>
    index === 0 ? { ...unit, residualId: 'R-UNKNOWN-01' } : unit,
  );
}

/** 构造 adapted 但缺少残余 ID 的清单。 */
function withAdaptedWithoutResidual() {
  return PHASE7_UNITS.map((unit, index) =>
    index === 0 ? { ...unit, status: 'adapted' as const, residualId: undefined } : unit,
  );
}

describe('manifest residual validation', () => {
  it('真实清单无错误', () => {
    expect(validateManifest()).toEqual([]);
    expect(
      validateManifestData({
        units: PHASE7_UNITS,
        domains: PHASE7_DOMAINS,
        residuals: PHASE7_RESIDUALS,
      }),
    ).toEqual([]);
  });

  it('单元 ID 重复时报错', () => {
    const errors = validateManifestData({
      units: withDuplicateUnit(),
      domains: PHASE7_DOMAINS,
      residuals: PHASE7_RESIDUALS,
    });
    expect(errors.some((error) => error.includes('单元 ID 重复'))).toBe(true);
  });

  it('引用未知残余时报错', () => {
    const errors = validateManifestData({
      units: withUnknownResidual(),
      domains: PHASE7_DOMAINS,
      residuals: PHASE7_RESIDUALS,
    });
    expect(errors.some((error) => error.includes('R-UNKNOWN-01'))).toBe(true);
  });

  it('adapted 缺少残余 ID 时报错', () => {
    const errors = validateManifestData({
      units: withAdaptedWithoutResidual(),
      domains: PHASE7_DOMAINS,
      residuals: PHASE7_RESIDUALS,
    });
    expect(errors.some((error) => error.includes('缺少残余 ID'))).toBe(true);
  });

  it('残余 ID 重复时报错', () => {
    const errors = validateManifestData({
      units: PHASE7_UNITS,
      domains: PHASE7_DOMAINS,
      residuals: [...PHASE7_RESIDUALS, PHASE7_RESIDUALS[0]],
    });
    expect(errors.some((error) => error.includes('残余 ID 重复'))).toBe(true);
  });

  it('残余缺少负责工作流时报错', () => {
    const residuals = PHASE7_RESIDUALS.map((item, index) =>
      index === 0 ? { ...item, owner: '' } : item,
    );
    const errors = validateManifestData({
      units: PHASE7_UNITS,
      domains: PHASE7_DOMAINS,
      residuals,
    });
    expect(errors.some((error) => error.includes('缺少负责工作流'))).toBe(true);
  });
});
