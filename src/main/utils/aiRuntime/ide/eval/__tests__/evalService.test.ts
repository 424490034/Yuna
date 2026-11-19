import {
  createEvalService,
  createPythonEvalService,
  resetEvalService,
  runEvalCell,
} from '../evalService';

// 断言结果成功并返回文本，避免测试中散落非空断言
function requireText(result: { status: string; output?: { text: string } }): string {
  expect(result.status).toBe('ok');
  if (!result.output) {
    throw new Error('缺少输出');
  }
  return result.output.text;
}

describe('evalService', () => {
  it('服务实例在多个单元格之间保持持久会话', async () => {
    const service = await createEvalService({ perCellTimeoutMs: 1000 });

    try {
      expect(requireText(await service.runCell({ code: 'var serviceValue = 5; serviceValue' }))).toBe('5');
      expect(requireText(await service.runCell({ code: 'serviceValue * 3' }))).toBe('15');
    } finally {
      service.dispose();
    }
  });

  it('默认门面函数复用同一个持久会话并可重置', async () => {
    try {
      expect(requireText(await runEvalCell({ code: 'var facadeValue = 6; facadeValue' }))).toBe('6');
      expect(requireText(await runEvalCell({ code: 'facadeValue + 1' }))).toBe('7');

      await resetEvalService();

      const afterReset = await runEvalCell({ code: 'typeof facadeValue' });
      expect(requireText(afterReset)).toBe('undefined');
    } finally {
      await resetEvalService();
    }
  });

  it('删除后再次调用门面函数会重建会话', async () => {
    const service = await createEvalService();
    service.dispose();

    const result = await runEvalCell({ code: '2 + 3' });
    expect(requireText(result)).toBe('5');

    await resetEvalService();
  });

  it('Python 服务需显式创建并保持独立会话', async () => {
    const service = await createPythonEvalService({ perCellTimeoutMs: 5000 });

    try {
      expect(requireText(await service.runCell({ code: 'pyFacade = 7' }))).toBe('');
      expect(requireText(await service.runCell({ code: 'pyFacade * 2' }))).toBe('14');
    } finally {
      service.dispose();
    }

    await expect(service.runCell({ code: '1 + 1' })).rejects.toThrow('已释放');
  });
});
