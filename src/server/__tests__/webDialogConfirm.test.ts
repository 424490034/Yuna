/**
 * @jest-environment jsdom
 */
import { createRequire } from 'node:module';

/** 以 CommonJS 方式加载 Web 脚本 */
const requireWeb = createRequire(__filename);

/** 确认选项 */
interface ConfirmOptions {
  /** 标题 */
  title?: string;
  /** 确认按钮文案 */
  confirmLabel?: string;
  /** 处理中文案 */
  loadingLabel?: string;
  /** 是否危险操作 */
  danger?: boolean;
  /** 失败提示 */
  failureMessage?: string;
  /** 确认后执行的请求 */
  run?: () => Promise<void>;
}

/** 弹窗模块结构 */
interface DialogShape {
  /** 确认弹窗 */
  confirm: (message: string, options?: ConfirmOptions) => Promise<boolean>;
  /** 关闭弹窗 */
  close: () => void;
}

/** 读取弹窗模块 */
const loadDialogs = (): DialogShape => {
  requireWeb('../web/ui.js');
  requireWeb('../web/dialogs.js');
  return (window as unknown as { YunaDialogs: DialogShape }).YunaDialogs;
};

/**
 * 等待异步状态刷新
 * @returns 完成信号
 */
const flush = async (): Promise<void> => {
  await Promise.resolve();
  await Promise.resolve();
};

describe('web 确认弹窗执行与 loading', () => {
  /** 弹窗模块 */
  let dialogs: DialogShape;
  /** 确认按钮 */
  let confirmButton: HTMLButtonElement;
  /** 取消按钮 */
  let cancelButton: HTMLButtonElement;

  beforeAll(() => {
    document.body.innerHTML = `
      <main id="main-content" tabindex="-1"></main>
      <div id="modal" hidden>
        <div id="modal-backdrop"></div>
        <div class="modal__panel" role="dialog" aria-modal="true" tabindex="-1">
          <h3 id="modal-title"></h3>
          <button id="modal-close" type="button">关闭</button>
          <div id="modal-body"></div>
          <div id="modal-actions"></div>
        </div>
      </div>
    `;
    dialogs = loadDialogs();
  });

  beforeEach(() => {
    const modal = document.getElementById('modal') as HTMLElement;
    modal.hidden = true;
    (document.getElementById('modal-title') as HTMLElement).textContent = '';
    (document.getElementById('modal-body') as HTMLElement).textContent = '';
    (document.getElementById('modal-actions') as HTMLElement).textContent = '';
  });

  afterEach(() => {
    dialogs.close();
  });

  // 启动确认弹窗并读取按钮
  const startConfirm = (options: ConfirmOptions): Promise<boolean> => {
    const promise = dialogs.confirm('确认执行该操作？', options);
    const buttons = Array.from(
      document.querySelectorAll<HTMLButtonElement>('#modal-actions button'),
    );
    cancelButton = buttons[0];
    confirmButton = buttons[1];
    return promise;
  };

  it('请求执行期间保持弹窗并显示 loading，成功后关闭', async () => {
    let resolveRun: (() => void) | null = null;
    const run = jest.fn(
      () =>
        new Promise<void>((resolve) => {
          resolveRun = resolve;
        }),
    );
    const promise = startConfirm({
      confirmLabel: '删除',
      loadingLabel: '删除中',
      danger: true,
      run,
    });

    confirmButton.click();
    expect(run).toHaveBeenCalledTimes(1);
    expect(confirmButton.disabled).toBe(true);
    expect(confirmButton.textContent).toBe('删除中');
    expect(confirmButton.getAttribute('aria-busy')).toBe('true');
    expect(cancelButton.disabled).toBe(true);
    expect((document.getElementById('modal') as HTMLElement).hidden).toBe(false);

    confirmButton.click();
    expect(run).toHaveBeenCalledTimes(1);

    (resolveRun as unknown as (() => void) | null)?.();
    await expect(promise).resolves.toBe(true);
    expect((document.getElementById('modal') as HTMLElement).hidden).toBe(true);
  });

  it('请求失败时保留弹窗并展示错误，可取消关闭', async () => {
    const promise = startConfirm({
      confirmLabel: '删除',
      loadingLabel: '删除中',
      failureMessage: '删除失败',
      run: () => Promise.reject(new Error('网络异常')),
    });

    confirmButton.click();
    await flush();

    const modal = document.getElementById('modal') as HTMLElement;
    const errorNode = modal.querySelector('.alert') as HTMLElement | null;
    expect(modal.hidden).toBe(false);
    expect(errorNode?.hidden).toBe(false);
    expect(errorNode?.textContent).toContain('删除失败');
    expect(errorNode?.textContent).toContain('网络异常');
    expect(confirmButton.disabled).toBe(false);
    expect(confirmButton.textContent).toBe('删除');

    cancelButton.click();
    await expect(promise).resolves.toBe(false);
    expect(modal.hidden).toBe(true);
  });

  it('取消时不执行确认请求', async () => {
    const run = jest.fn(() => Promise.resolve());
    const promise = startConfirm({ confirmLabel: '删除', run });

    cancelButton.click();
    await expect(promise).resolves.toBe(false);
    expect(run).not.toHaveBeenCalled();
  });
});
