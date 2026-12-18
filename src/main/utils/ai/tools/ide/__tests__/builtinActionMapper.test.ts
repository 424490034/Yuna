// info 统一浏览器动作到内置 playwright 入参映射测试。

import {
  mapBuiltinBrowserAction,
  BUILTIN_ACTION_CLOSE,
} from '../builtinActionMapper';

/** status 动作原样映射为 playwright status */
test('maps status action to playwright status', () => {
  const result = mapBuiltinBrowserAction({ action: 'status' });
  expect(result.ok).toBe(true);
  if (result.ok) expect(result.closeAction).toBeUndefined();
  if (result.ok) expect(result.args).toEqual({ action: 'status' });
});

/** open 动作映射为 playwright navigate 并携带 url */
test('maps open action to playwright navigate', () => {
  const result = mapBuiltinBrowserAction({ action: 'open', url: 'https://example.com' });
  expect(result.ok).toBe(true);
  if (result.ok) expect(result.args).toEqual({ action: 'navigate', url: 'https://example.com' });
});

/** open 缺 url 属业务错误 */
test('rejects open action without url', () => {
  const result = mapBuiltinBrowserAction({ action: 'open' });
  expect(result.ok).toBe(false);
});

/** snapshot 动作原样映射 */
test('maps snapshot action to playwright snapshot', () => {
  const result = mapBuiltinBrowserAction({ action: 'snapshot' });
  expect(result.ok).toBe(true);
  if (result.ok) expect(result.args).toEqual({ action: 'snapshot' });
});

/** screenshot 动作映射 full_page 与 file_path */
test('maps screenshot action with full page and path', () => {
  const result = mapBuiltinBrowserAction({
    action: 'screenshot',
    full_page: true,
    path: 'shots/page.png',
  });
  expect(result.ok).toBe(true);
  if (result.ok) expect(result.args).toEqual({
    action: 'screenshot',
    full_page: true,
    file_path: 'shots/page.png',
  });
});

/** close 动作返回关闭标记，不走 playwright 动作 */
test('marks close action as dedicated close command', () => {
  const result = mapBuiltinBrowserAction({ action: 'close' });
  expect(result.ok).toBe(true);
  if (result.ok) expect(result.closeAction).toBe(BUILTIN_ACTION_CLOSE);
});

/** act click 携带定位与文本参数 */
test('maps act click with locator fields', () => {
  const result = mapBuiltinBrowserAction({
    action: 'act',
    operation: 'click',
    selector: '#submit',
    text: '提交',
  });
  expect(result.ok).toBe(true);
  if (result.ok) expect(result.args).toEqual({
    action: 'click',
    selector: '#submit',
    text: '提交',
  });
});

/** act fill 将 value 转为 playwright text */
test('maps act fill value to text', () => {
  const result = mapBuiltinBrowserAction({
    action: 'act',
    operation: 'fill',
    selector: '#name',
    value: 'hello',
  });
  expect(result.ok).toBe(true);
  if (result.ok) expect(result.args).toEqual({
    action: 'fill',
    selector: '#name',
    text: 'hello',
  });
});

/** act press_key 保留按键名 */
test('maps act press key', () => {
  const result = mapBuiltinBrowserAction({
    action: 'act',
    operation: 'press_key',
    key: 'Enter',
  });
  expect(result.ok).toBe(true);
  if (result.ok) expect(result.args).toEqual({ action: 'press_key', key: 'Enter' });
});

/** act scroll 将 value 转为纵向偏移数字 */
test('maps act scroll value to numeric delta', () => {
  const result = mapBuiltinBrowserAction({
    action: 'act',
    operation: 'scroll',
    value: '320',
  });
  expect(result.ok).toBe(true);
  if (result.ok) expect(result.args).toEqual({ action: 'scroll', delta_y: 320 });
});

/** act scroll 非数字 value 属业务错误 */
test('rejects scroll with non numeric value', () => {
  const result = mapBuiltinBrowserAction({
    action: 'act',
    operation: 'scroll',
    value: 'down',
  });
  expect(result.ok).toBe(false);
});

/** act wait 映射为 playwright wait_for 并保留超时 */
test('maps act wait with timeout', () => {
  const result = mapBuiltinBrowserAction({
    action: 'act',
    operation: 'wait',
    text: '加载完成',
    timeout_ms: 2000,
  });
  expect(result.ok).toBe(true);
  if (result.ok) expect(result.args).toEqual({
    action: 'wait_for',
    text: '加载完成',
    timeout_ms: 2000,
  });
});

/** act navigate 映射为 playwright navigate */
test('maps act navigate to playwright navigate', () => {
  const result = mapBuiltinBrowserAction({
    action: 'act',
    operation: 'navigate',
    url: 'https://example.com/next',
  });
  expect(result.ok).toBe(true);
  if (result.ok) expect(result.args).toEqual({
    action: 'navigate',
    url: 'https://example.com/next',
  });
});

/** 未知 act operation 属业务错误 */
test('rejects unknown act operation', () => {
  const result = mapBuiltinBrowserAction({
    action: 'act',
    operation: 'drag',
  });
  expect(result.ok).toBe(false);
});

/** 未知顶层动作属业务错误 */
test('rejects unknown top level action', () => {
  const result = mapBuiltinBrowserAction({ action: 'replay' });
  expect(result.ok).toBe(false);
});
