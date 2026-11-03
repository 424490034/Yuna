// info OneBot 审批转发角色校验测试

import { checkApprovalRelayRoles } from '../onebotApprovalRoles';

describe('checkApprovalRelayRoles', () => {
  it('开关关闭时不校验角色', () => {
    expect(checkApprovalRelayRoles({ enabled: false })).toEqual({ ok: true });
  });

  it('开启且存在超管或管理员时通过', () => {
    expect(checkApprovalRelayRoles({ enabled: true, ownerIds: ['1'] })).toEqual({ ok: true });
    expect(checkApprovalRelayRoles({ enabled: true, adminIds: ['2'] })).toEqual({ ok: true });
  });

  it('开启但角色全空时返回告警', () => {
    const result = checkApprovalRelayRoles({ enabled: true, ownerIds: [], adminIds: ['  '] });
    expect(result.ok).toBe(false);
    expect(result.warning).toContain('未配置超管或管理员');
  });
});
