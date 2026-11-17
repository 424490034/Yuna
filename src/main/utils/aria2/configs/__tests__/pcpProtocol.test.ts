import {
  PCP_MAP_OPCODE,
  PCP_RESPONSE_FLAG,
  PCP_VERSION,
  PcpError,
  buildPcpMapRequest,
  parsePcpMapResponse,
  readPcpAddress,
  writePcpAddress,
} from '../pcpProtocol';

/** 构建成功响应 */
const buildResponse = (nonce: Buffer): Buffer => {
  const buffer = Buffer.alloc(60);
  buffer[0] = PCP_VERSION;
  buffer[1] = PCP_RESPONSE_FLAG | PCP_MAP_OPCODE;
  buffer.writeUInt32BE(3600, 4);
  nonce.copy(buffer, 24);
  buffer[36] = 6;
  buffer.writeUInt16BE(6881, 40);
  buffer.writeUInt16BE(6881, 42);
  writePcpAddress(buffer, 44, '203.0.113.9');
  return buffer;
};

describe('PCP protocol', () => {
  it('构建 60 字节 MAP 请求', () => {
    const nonce = Buffer.alloc(12, 1);
    const request = buildPcpMapRequest({
      clientIp: '192.168.1.10',
      nonce,
      protocol: 6,
      internalPort: 6881,
      suggestedExternalPort: 6881,
      lifetime: 3600,
    });
    expect(request).toHaveLength(60);
    expect(request[0]).toBe(PCP_VERSION);
    expect(request[1]).toBe(PCP_MAP_OPCODE);
    expect(request.readUInt32BE(4)).toBe(3600);
    expect(request[18]).toBe(0xff);
    expect(request[19]).toBe(0xff);
    expect([...request.subarray(20, 24)]).toEqual([192, 168, 1, 10]);
    expect(request[36]).toBe(6);
    expect(request.readUInt16BE(40)).toBe(6881);
  });

  it('解析成功响应与外部地址', () => {
    const nonce = Buffer.alloc(12, 2);
    const response = parsePcpMapResponse(buildResponse(nonce), nonce);
    expect(response.lifetime).toBe(3600);
    expect(response.externalPort).toBe(6881);
    expect(response.externalIp).toBe('203.0.113.9');
  });

  it('解析失败结果码', () => {
    const nonce = Buffer.alloc(12, 3);
    const buffer = buildResponse(nonce);
    buffer[3] = 2;
    expect(() => parsePcpMapResponse(buffer, nonce)).toThrow(PcpError);
  });

  it('IPv6 地址读写往返', () => {
    const buffer = Buffer.alloc(16);
    expect(writePcpAddress(buffer, 0, '2001:db8::1')).toBe(true);
    expect(readPcpAddress(buffer, 0)).toBe('2001:db8:0:0:0:0:0:1');
  });
});
