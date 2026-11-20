/**
 * @jest-environment node
 */
// info 网关耗尽上游凭证判定：仅 502 且错误信封携带标识时命中
import {
  GATEWAY_CREDENTIALS_EXHAUSTED_CODE,
  isGatewayCredentialsExhaustedBody,
  isGatewayCredentialsExhaustedError,
} from '../gatewayExhaustionCore';

/** 构造携带状态与响应体的错误对象 */
function makeError(status: number, body: string): Error {
  const error = new Error('provider failed');
  const carrier = error as unknown as Record<string, unknown>;
  carrier.status = status;
  carrier.responseBody = body;
  return error;
}

describe('网关耗尽上游凭证判定', () => {
  it('响应体文本命中标识', () => {
    expect(isGatewayCredentialsExhaustedBody(`{"error":{"code":"${GATEWAY_CREDENTIALS_EXHAUSTED_CODE}"}}`)).toBe(true);
    expect(isGatewayCredentialsExhaustedBody('plain text')).toBe(false);
    expect(isGatewayCredentialsExhaustedBody(undefined)).toBe(false);
  });

  it('502 + 错误信封 code/type 命中', () => {
    expect(
      isGatewayCredentialsExhaustedError(
        makeError(502, `{"error":{"code":"${GATEWAY_CREDENTIALS_EXHAUSTED_CODE}"}}`),
      ),
    ).toBe(true);
    expect(
      isGatewayCredentialsExhaustedError(
        makeError(502, `{"error":{"type":"${GATEWAY_CREDENTIALS_EXHAUSTED_CODE}"}}`),
      ),
    ).toBe(true);
  });

  it('detail 字段与 cause 链同样识别', () => {
    const detailError = new Error('native_http_502');
    (detailError as unknown as Record<string, unknown>).statusCode = 502;
    (detailError as unknown as Record<string, unknown>).detail = GATEWAY_CREDENTIALS_EXHAUSTED_CODE;
    expect(isGatewayCredentialsExhaustedError(detailError)).toBe(true);

    const cause = new Error(`{"error":{"code":"${GATEWAY_CREDENTIALS_EXHAUSTED_CODE}"}}`);
    (cause as unknown as Record<string, unknown>).status = 502;
    const wrapped = new Error('wrapper');
    (wrapped as unknown as Record<string, unknown>).status = 502;
    (wrapped as unknown as Record<string, unknown>).cause = cause;
    expect(isGatewayCredentialsExhaustedError(wrapped)).toBe(true);
  });

  it('非 502 或 502 其他错误不命中（保持瞬态）', () => {
    expect(
      isGatewayCredentialsExhaustedError(
        makeError(503, `{"error":{"code":"${GATEWAY_CREDENTIALS_EXHAUSTED_CODE}"}}`),
      ),
    ).toBe(false);
    expect(isGatewayCredentialsExhaustedError(makeError(502, 'Bad Gateway'))).toBe(false);
    expect(isGatewayCredentialsExhaustedError(new Error('network down'))).toBe(false);
  });
});
