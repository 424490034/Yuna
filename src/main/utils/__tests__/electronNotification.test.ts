import notifier from 'electron-notifications-win';
import { winNotification } from '../ElectronNotification';

jest.mock('electron-notifications-win', () => ({
  __esModule: true,
  default: { config: jest.fn(), notify: jest.fn() },
}));

jest.mock('../../config/config', () => ({ RESOURCES_PATH_ICON: 'icon.png' }));

/** 构造模拟事件发射器（记录订阅并在 emit 时分发） */
function createEmitterMock(): { on: jest.Mock; emit: (event: string, id: number) => void } {
  const listeners = new Map<string, (id: number) => void>();
  const on = jest.fn((event: string, listener: (id: number) => void) => {
    listeners.set(event, listener);
  });
  const emit = (event: string, id: number) => {
    const listener = listeners.get(event);
    if (listener) { listener(id); }
  };
  return { on, emit };
}

/** winNotification：系统通知发送与点击回调订阅 */
describe('winNotification', () => {
  beforeEach(() => {
    (notifier.notify as jest.Mock).mockReset();
  });

  it('未传 onClick 时正常发送且不订阅 click 事件', () => {
    const emitter = createEmitterMock();
    (notifier.notify as jest.Mock).mockReturnValue(emitter);
    winNotification({ title: '标题', body: '内容' });
    expect(notifier.notify).toHaveBeenCalledTimes(1);
    expect(notifier.notify).toHaveBeenCalledWith({
      title: '标题',
      body: '内容',
      autoClose: true,
      icon: 'icon.png',
    });
    expect(emitter.on).not.toHaveBeenCalled();
  });

  it('传 onClick 时订阅 click 并转发通知 id', () => {
    const emitter = createEmitterMock();
    (notifier.notify as jest.Mock).mockReturnValue(emitter);
    const onClick = jest.fn();
    winNotification({ title: '标题', body: '内容', onClick });
    expect(emitter.on).toHaveBeenCalledWith('click', expect.any(Function));
    emitter.emit('click', 7);
    expect(onClick).toHaveBeenCalledTimes(1);
    expect(onClick).toHaveBeenCalledWith(7);
  });

  it('notify 返回 undefined 时不崩溃', () => {
    (notifier.notify as jest.Mock).mockReturnValue(undefined);
    expect(() => winNotification({ title: 'a', body: 'b', onClick: jest.fn() })).not.toThrow();
  });

  it('notify 返回缺少 on 方法的对象时不崩溃', () => {
    (notifier.notify as jest.Mock).mockReturnValue({});
    expect(() => winNotification({ title: 'a', body: 'b', onClick: jest.fn() })).not.toThrow();
  });
});
