/**
 * @jest-environment node
 */
// info 子代理命令边界：其他 agent 会话/用户数据/凭据目录一律拒绝，工作区内命令放行
import { checkSubagentCommandBoundary } from '../shellCommandCore';

describe('checkSubagentCommandBoundary', () => {
  it('拒绝其他 agent 会话目录', () => {
    expect(checkSubagentCommandBoundary('dir C:\\Users\\1\\.kimi\\session')).not.toBeNull();
    expect(checkSubagentCommandBoundary('cat ~/.omp/agent/agent.db')).not.toBeNull();
    expect(checkSubagentCommandBoundary('type %USERPROFILE%\\.claude\\history')).not.toBeNull();
  });

  it('拒绝用户数据与临时 agent 目录', () => {
    expect(
      checkSubagentCommandBoundary('dir C:\\Users\\1\\AppData\\Local\\Temp\\opencode\\omp-agent'),
    ).not.toBeNull();
    expect(
      checkSubagentCommandBoundary('dir node_modules\\.cache\\yuna-debug-userdata-ide'),
    ).not.toBeNull();
  });

  it('拒绝凭据目录', () => {
    expect(checkSubagentCommandBoundary('dir C:\\Users\\1\\.ssh')).not.toBeNull();
    expect(checkSubagentCommandBoundary('dir ~/.aws')).not.toBeNull();
    expect(checkSubagentCommandBoundary('dir ~/.gnupg')).not.toBeNull();
  });

  it('放行工作区内普通命令', () => {
    expect(checkSubagentCommandBoundary('git status')).toBeNull();
    expect(checkSubagentCommandBoundary('node -e "console.log(1)"')).toBeNull();
    expect(checkSubagentCommandBoundary('dir src\\main')).toBeNull();
  });
});
