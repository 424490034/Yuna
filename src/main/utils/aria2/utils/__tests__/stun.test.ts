import { parseStunResponse } from '../stun';

/** STUN 魔术字 */
const MAGIC_COOKIE = 0x2112a442;

/**
 * 构造带 XOR 映射地址的 STUN 响应
 * @param transactionId 事务标识
 * @param ip 外网 IP
 * @param port 外网端口
 * @returns 响应数据
 */
const buildXorResponse = (
  transactionId: Buffer,
  ip: string,
  port: number,
): Buffer => {
  const response = Buffer.alloc(32);
  response.writeUInt16BE(0x0101, 0);
  response.writeUInt16BE(12, 2);
  response.writeUInt32BE(MAGIC_COOKIE, 4);
  transactionId.copy(response, 8);

  response.writeUInt16BE(0x0020, 20);
  response.writeUInt16BE(8, 22);
  response.writeUInt16BE(0, 24);
  response.writeUInt8(0x01, 25);
  response.writeUInt16BE(port ^ (MAGIC_COOKIE >> 16), 26);

  const ipBytes = ip.split('.').map((item) => Number(item));
  response.writeUInt8(ipBytes[0] ^ ((MAGIC_COOKIE >> 24) & 0xff), 28);
  response.writeUInt8(ipBytes[1] ^ ((MAGIC_COOKIE >> 16) & 0xff), 29);
  response.writeUInt8(ipBytes[2] ^ ((MAGIC_COOKIE >> 8) & 0xff), 30);
  response.writeUInt8(ipBytes[3] ^ (MAGIC_COOKIE & 0xff), 31);

  return response;
};

describe('parseStunResponse', () => {
  const transactionId = Buffer.from('0123456789abcdef01234567', 'hex');

  it('解析 XOR 映射地址', () => {
    const response = buildXorResponse(transactionId, '203.0.113.7', 54321);
    expect(parseStunResponse(response, transactionId)).toEqual({
      ip: '203.0.113.7',
      port: 54321,
    });
  });

  it('事务标识不匹配时返回 null', () => {
    const response = buildXorResponse(transactionId, '203.0.113.7', 54321);
    expect(
      parseStunResponse(
        response,
        Buffer.from('ffffffffffffffffffffffff', 'hex'),
      ),
    ).toBeNull();
  });

  it('非绑定响应返回 null', () => {
    const response = buildXorResponse(transactionId, '203.0.113.7', 54321);
    response.writeUInt16BE(0x0002, 0);
    expect(parseStunResponse(response, transactionId)).toBeNull();
  });
});
