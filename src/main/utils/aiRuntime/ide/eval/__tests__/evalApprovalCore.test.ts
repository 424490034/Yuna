import { createEvalApprovalLedger } from '../evalApprovalCore';

describe('evalApprovalCore', () => {
  it('创建待审批记录并批准', () => {
    const ledger = createEvalApprovalLedger({ idFactory: () => 'req-1' });

    const created = ledger.request({ tool: 'edit', reason: '需要写入文件' });
    expect(created.requestId).toBe('req-1');
    expect(created.status).toBe('pending');
    expect(created.reason).toBe('需要写入文件');

    const approved = ledger.approve('req-1', '允许写入');
    expect(approved?.status).toBe('approved');
    expect(approved?.decisionReason).toBe('允许写入');
    expect(ledger.get('req-1')?.status).toBe('approved');
  });

  it('拒绝待审批记录并保留原因', () => {
    const ledger = createEvalApprovalLedger({ idFactory: () => 'req-2' });
    ledger.request({ tool: 'bash' });

    const denied = ledger.deny('req-2', '命令风险过高');

    expect(denied?.status).toBe('denied');
    expect(denied?.decisionReason).toBe('命令风险过高');
    expect(ledger.get('req-2')?.status).toBe('denied');
  });

  it('批准后只能一次性消费', () => {
    const ledger = createEvalApprovalLedger({ idFactory: () => 'req-3' });
    ledger.request({ tool: 'edit' });
    ledger.approve('req-3');

    expect(ledger.consume('req-3')?.status).toBe('approved');
    expect(ledger.consume('req-3')).toBeNull();
    expect(ledger.get('req-3')).toBeNull();
  });

  it('过期记录不能批准且消费时返回 expired', () => {
    let clock = 1000;
    const ledger = createEvalApprovalLedger({
      ttlMs: 100,
      now: () => clock,
      idFactory: () => 'req-4',
    });
    ledger.request({ tool: 'edit' });

    clock += 101;

    expect(ledger.get('req-4')?.status).toBe('expired');
    expect(ledger.approve('req-4')).toBeNull();
    expect(ledger.consume('req-4')?.status).toBe('expired');
    expect(ledger.consume('req-4')).toBeNull();
  });

  it('清理过期记录并返回数量', () => {
    let clock = 1000;
    const ledger = createEvalApprovalLedger({
      ttlMs: 50,
      now: () => clock,
      idFactory: () => 'req-5',
    });
    ledger.request({ tool: 'edit' });
    clock += 60;

    expect(ledger.purgeExpired()).toBe(1);
    expect(ledger.list()).toHaveLength(0);
  });

  it('重复请求同一标识时复用未过期记录', () => {
    const ledger = createEvalApprovalLedger({ idFactory: () => 'req-6' });

    const first = ledger.request({ tool: 'edit' });
    ledger.approve('req-6');
    const second = ledger.request({ tool: 'edit' });

    expect(second.requestId).toBe(first.requestId);
    expect(second.status).toBe('approved');
  });
});
