/**
 * 分享类型化脱敏单测
 */
import { redactShareSnapshot } from '../shareRedactCore';
import { createSampleSnapshot } from './helpers/shareFixtures';

describe('分享类型化脱敏', () => {
  it('路径按字段类型折叠父目录并保留文件名', () => {
    const { snapshot } = redactShareSnapshot(createSampleSnapshot());
    const args = snapshot.messages[1].toolArguments ?? {};

    expect(snapshot.context.cwd).toBe('~/…/work/project');
    expect(args.file_path).toBe('~/…/src/main.ts');
    expect(args.workspace).toBe('[path]/src/index.ts');
  });

  it('URL 去掉用户信息、脱敏密钥参数并保留可分享部分', () => {
    const { snapshot } = redactShareSnapshot(createSampleSnapshot());
    const url = snapshot.context.urls?.[0] ?? '';
    const args = snapshot.messages[1].toolArguments ?? {};

    expect(url.startsWith('https://')).toBe(true);
    expect(url).toContain('/api?token=[secret]&page=2');
    expect(url).not.toContain('bob');
    expect(url).not.toContain('10.0.0.8');
    expect(String(args.url)).toContain('https://');
    expect(String(args.url)).toContain('/v1?key=[secret]&page=2');
  });

  it('密钥字段整值替换，嵌套同名键同样生效', () => {
    const { snapshot } = redactShareSnapshot(createSampleSnapshot());
    const args = snapshot.messages[1].toolArguments ?? {};
    const nested = args.nested as Record<string, unknown> | undefined;

    expect(args.token).toBe('[secret]');
    expect(nested?.password).toBe('[secret]');
    expect(nested?.note).toBe('ok');
  });

  it('自由文本只扫描凭据，不破坏普通语义', () => {
    const { snapshot } = redactShareSnapshot(createSampleSnapshot());
    const user = snapshot.messages[0];

    expect(user.content).toContain('请检查');
    expect(user.content).toContain('[secret]');
    expect(user.content).not.toContain('sk-abcdefghijklmnopqrstuvwxyz');
    expect(snapshot.messages[1].toolResult).not.toContain('sk-abcdefghijklmnopqrstuvwxyz');
  });

  it('公网主机名保留后两级域名，私网主机名整体隐藏', () => {
    const { snapshot } = redactShareSnapshot(createSampleSnapshot());
    const args = snapshot.messages[1].toolArguments ?? {};

    expect(snapshot.context.hostname).toMatch(/^host-[0-9a-f]{8}\.example\.com$/);
    expect(String(args.hostname)).toMatch(/^host-[0-9a-f]{8}$/);
    expect(String(args.hostname)).not.toContain('localhost');
  });

  it('用户名稳定伪名，同一用户在多处映射一致', () => {
    const { snapshot } = redactShareSnapshot(createSampleSnapshot());
    const args = snapshot.messages[1].toolArguments ?? {};

    expect(snapshot.context.username).toMatch(/^user-[0-9a-f]{8}$/);
    expect(args.username).toBe(snapshot.context.username);
    expect(snapshot.context.username).not.toBe('alice');
  });

  it('返回各类型命中统计', () => {
    const { counts } = redactShareSnapshot(createSampleSnapshot());

    expect(counts.paths).toBe(2);
    expect(counts.urls).toBe(2);
    expect(counts.hostnames).toBe(2);
    expect(counts.usernames).toBe(2);
    expect(counts.secrets).toBeGreaterThanOrEqual(4);
  });

  it('脱敏后不残留原始敏感值', () => {
    const { snapshot } = redactShareSnapshot(createSampleSnapshot());
    const text = JSON.stringify(snapshot);

    expect(text).not.toContain('alice');
    expect(text).not.toContain('super-secret-value');
    expect(text).not.toContain('p@ss');
    expect(text).not.toContain('sk-abcdefghijklmnopqrstuvwxyz');
    expect(text).not.toContain('10.0.0.8');
    expect(text).toContain('[secret]');
    expect(text).toContain('[path]');
  });

  it('不修改原始快照对象', () => {
    const original = createSampleSnapshot();
    redactShareSnapshot(original);

    expect(original.context.username).toBe('alice');
    expect(original.messages[1].toolArguments?.token).toBe('super-secret-value');
  });
});
