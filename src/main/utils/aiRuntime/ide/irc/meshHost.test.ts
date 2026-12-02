import { ensureAgentMeshWired, isAgentMeshEnabled, resetAgentMeshForTests } from './meshHost';

describe('meshHost', () => {
  afterEach(() => resetAgentMeshForTests());

  it('isAgentMeshEnabled：task.crossInstance 缺省开启', () => {
    expect(isAgentMeshEnabled(undefined)).toBe(true);
    expect(isAgentMeshEnabled({})).toBe(true);
    expect(isAgentMeshEnabled({ irc: { enabled: true } })).toBe(true);
    expect(isAgentMeshEnabled({ 'task.crossInstance': true })).toBe(true);
    expect(isAgentMeshEnabled({ 'irc.mesh': true })).toBe(true);
  });

  it('isAgentMeshEnabled：显式关闭跨实例或 IRC 时退出', () => {
    expect(isAgentMeshEnabled({ 'task.crossInstance': false })).toBe(false);
    expect(isAgentMeshEnabled({ task: { crossInstance: false } })).toBe(false);
    expect(isAgentMeshEnabled({ 'irc.mesh': false })).toBe(false);
    expect(isAgentMeshEnabled({ 'irc.enabled': false })).toBe(false);
    expect(isAgentMeshEnabled({ irc: false })).toBe(false);
    expect(isAgentMeshEnabled({ irc: { enabled: false, mesh: true } })).toBe(false);
  });

  it('isAgentMeshEnabled：task.crossInstance 优先于旧键', () => {
    expect(isAgentMeshEnabled({ 'task.crossInstance': true, 'irc.mesh': false })).toBe(true);
    expect(isAgentMeshEnabled({ 'task.crossInstance': false, 'irc.mesh': true })).toBe(false);
  });

  it('ensureAgentMeshWired：缺少绝对项目目录时不接入', () => {
    expect(() => ensureAgentMeshWired({ projectDir: null, settings: {} })).not.toThrow();
    expect(() => ensureAgentMeshWired({ projectDir: 'relative/path', settings: {} })).not.toThrow();
  });

  it('ensureAgentMeshWired：显式关闭跨实例时不接入', () => {
    expect(() =>
      ensureAgentMeshWired({ projectDir: '/proj', settings: { 'task.crossInstance': false } }),
    ).not.toThrow();
  });
});
