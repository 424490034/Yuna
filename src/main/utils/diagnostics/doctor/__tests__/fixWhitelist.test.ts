// info 修复白名单测试：目录声明的修复项必须全部登记安全类型，未登记的一律拒绝

import { DOCTOR_CHECK_IDS, DOCTOR_CHECK_CATALOG } from '../../../../../shared/types/doctor';
import { findDoctorFixAllowance } from '../fixWhitelist';

describe('doctor fix whitelist', () => {
  it('目录声明的每个修复项都有安全类型登记', () => {
    for (const checkId of DOCTOR_CHECK_IDS) {
      for (const fix of DOCTOR_CHECK_CATALOG[checkId].fixes) {
        expect(findDoctorFixAllowance(checkId, fix.id)).toBeDefined();
      }
    }
  });

  it('白名单中的修复项必须已在目录声明', () => {
    expect(findDoctorFixAllowance('opencode-boot-health', 'cleanup-legacy-plugins')).toMatchObject({
      kind: 'config-write',
    });
    expect(findDoctorFixAllowance('mcp-servers-connected', 'restart')).toMatchObject({ kind: 'reconnect' });
    expect(findDoctorFixAllowance('runtime-managed-tools', 'reinstall')).toMatchObject({
      kind: 'binary-install',
    });
    expect(findDoctorFixAllowance('runtime-skills-health', 'import-system-skill')).toMatchObject({
      kind: 'skill-install',
    });
  });

  it('未登记的修复项返回 undefined', () => {
    expect(findDoctorFixAllowance('opencode-boot-health', 'restart')).toBeUndefined();
    expect(findDoctorFixAllowance('mcp-servers-connected', 'cleanup-legacy-plugins')).toBeUndefined();
  });
});
