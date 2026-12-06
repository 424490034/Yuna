/**
 * resolveReminderCore 测试 — 处置提醒与 pending 未满足说明的关键文案标记。
 */
import {
  renderResolveReminder,
  renderResolveUnsatisfied,
} from '../resolveReminderCore';

describe('resolveReminderCore', () => {
  describe('renderResolveReminder', () => {
    it('说明预览已暂存且文件未修改，并给出 resolve/reject', () => {
      const text = renderResolveReminder({
        toolName: 'stage_edit',
        isCommand: false,
        bashToolName: 'bash',
      });

      expect(text).toContain('stage_edit');
      expect(text).toContain('staged');
      expect(text).toContain('have not been modified');
      expect(text).toContain('resolve <reason>');
      expect(text).toContain('reject <reason>');
      expect(text).not.toContain('bash command');
    });

    it('命令方式时补充 bash 调用说明', () => {
      const text = renderResolveReminder({
        toolName: 'stage_edit',
        isCommand: true,
        bashToolName: 'run_shell',
      });

      expect(text).toContain('stage_edit');
      expect(text).toContain('resolve');
      expect(text).toContain('reject');
      expect(text).toContain('bash command');
      expect(text).toContain('run_shell');
    });
  });

  describe('renderResolveUnsatisfied', () => {
    it('说明存在 pending 需先 resolve/reject', () => {
      const text = renderResolveUnsatisfied({
        toolName: 'stage_edit',
        transportToolName: 'write',
      });

      expect(text).toContain('stage_edit');
      expect(text).toContain('write');
      expect(text).toContain('pending preview');
      expect(text).toContain('resolve <reason>');
      expect(text).toContain('reject <reason>');
      expect(text).not.toContain('attempted command');
    });

    it('包含被拦截命令时附注命令', () => {
      const text = renderResolveUnsatisfied({
        toolName: 'stage_edit',
        transportToolName: 'bash',
        invokedCommand: 'npm test',
      });

      expect(text).toContain('npm test');
      expect(text).toContain('attempted command');
      expect(text).toContain('resolve');
      expect(text).toContain('reject');
    });
  });
});
