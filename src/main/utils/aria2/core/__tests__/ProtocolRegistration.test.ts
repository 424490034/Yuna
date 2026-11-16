import {
  applyProtocolRegistration,
  readProtocolRegistration,
  type ProtocolRegistrationAdapter,
  type ProtocolScheme,
} from '../ProtocolRegistration';

/** 创建内存适配器 */
const createAdapter = (initial: ProtocolScheme[] = []): {
  adapter: ProtocolRegistrationAdapter;
  state: Set<ProtocolScheme>;
} => {
  const state = new Set<ProtocolScheme>(initial);
  return {
    state,
    adapter: {
      isRegistered: (scheme) => state.has(scheme),
      setRegistered: (scheme, enabled) => {
        if (enabled) {
          state.add(scheme);
        } else {
          state.delete(scheme);
        }
        return true;
      },
    },
  };
};

describe('ProtocolRegistration', () => {
  it('修复注册写入目标协议', () => {
    const { adapter, state } = createAdapter();
    const result = applyProtocolRegistration({
      schemes: ['yuna', 'magnet'],
      enabled: true,
      adapter,
    });
    expect(result.ok).toBe(true);
    expect(result.applied).toEqual(['yuna', 'magnet']);
    expect([...state]).toEqual(['yuna', 'magnet']);
  });

  it('取消注册移除全部协议', () => {
    const { adapter, state } = createAdapter(['yuna', 'magnet', 'mo', 'motrix']);
    const result = applyProtocolRegistration({
      schemes: ['yuna', 'magnet', 'mo', 'motrix'],
      enabled: false,
      adapter,
    });
    expect(result.ok).toBe(true);
    expect(state.size).toBe(0);
  });

  it('单个协议失败时返回失败列表', () => {
    const { adapter } = createAdapter();
    const result = applyProtocolRegistration({
      schemes: ['yuna', 'magnet'],
      enabled: true,
      adapter: {
        ...adapter,
        setRegistered: (scheme, enabled) => scheme !== 'magnet' && adapter.setRegistered(scheme, enabled),
      },
    });
    expect(result.ok).toBe(false);
    expect(result.failed).toEqual(['magnet']);
  });

  it('运行环境不支持时返回可诊断原因', () => {
    const result = applyProtocolRegistration({
      schemes: ['yuna'],
      enabled: true,
      adapter: null,
    });
    expect(result.ok).toBe(false);
    expect(result.reason).toContain('不支持');
  });

  it('读取协议注册状态', () => {
    const { adapter } = createAdapter(['yuna', 'mo']);
    const state = readProtocolRegistration(
      ['yuna', 'magnet', 'mo', 'motrix'],
      adapter,
    );
    expect(state).toEqual({
      yuna: true,
      magnet: false,
      mo: true,
      motrix: false,
    });
  });
});
