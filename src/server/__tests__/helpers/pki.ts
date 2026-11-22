import forge from 'node-forge';

/** 测试证书集合 */
export interface TestPki {
  /** CA 证书 */
  caPem: string;
  /** CA 私钥 */
  caKeyPem: string;
  /** 服务端证书 */
  serverCertPem: string;
  /** 服务端私钥 */
  serverKeyPem: string;
  /** 客户端证书 */
  clientCertPem: string;
  /** 客户端私钥 */
  clientKeyPem: string;
  /** 与客户端证书不匹配的私钥 */
  mismatchKeyPem: string;
  /** 通用私钥 */
  privateKeyPem: string;
  /** 加密私钥 */
  encryptedPrivateKeyPem: string;
}

/** 有效起始时间 */
const notBefore = new Date(Date.now() - 24 * 60 * 60 * 1000);
/** 有效结束时间 */
const notAfter = new Date(Date.now() + 24 * 60 * 60 * 1000);

/**
 * 签发证书
 * @param input 签发入参
 * @returns PEM 与私钥
 */
const issueCertificate = (input: {
  caCert: forge.pki.Certificate;
  caKey: forge.pki.rsa.PrivateKey;
  commonName: string;
  server: boolean;
}): { certPem: string; keyPem: string } => {
  const keys = forge.pki.rsa.generateKeyPair(2048);
  const cert = forge.pki.createCertificate();
  cert.publicKey = keys.publicKey;
  cert.serialNumber = `${Date.now()}${Math.floor(Math.random() * 1000)}`;
  cert.validity.notBefore = notBefore;
  cert.validity.notAfter = notAfter;
  cert.setSubject([{ name: 'commonName', value: input.commonName }]);
  cert.setIssuer(input.caCert.subject.attributes);
  cert.setExtensions([
    { name: 'basicConstraints', cA: false },
    { name: 'keyUsage', digitalSignature: true, keyEncipherment: true },
    input.server
      ? { name: 'extKeyUsage', serverAuth: true }
      : { name: 'extKeyUsage', clientAuth: true },
    ...(input.server
      ? [
          {
            name: 'subjectAltName',
            altNames: [
              { type: 2, value: 'localhost' },
              { type: 7, ip: '127.0.0.1' },
            ],
          },
        ]
      : []),
  ]);
  cert.sign(input.caKey, forge.md.sha256.create());
  return {
    certPem: forge.pki.certificateToPem(cert),
    keyPem: forge.pki.privateKeyToPem(keys.privateKey),
  };
};

/**
 * 创建测试 CA、服务端与客户端证书
 * @returns 证书集合
 */
export const createTestPki = (): TestPki => {
  const caKeys = forge.pki.rsa.generateKeyPair(2048);
  const caCert = forge.pki.createCertificate();
  caCert.publicKey = caKeys.publicKey;
  caCert.serialNumber = `${Date.now()}ca`;
  caCert.validity.notBefore = notBefore;
  caCert.validity.notAfter = notAfter;
  caCert.setSubject([{ name: 'commonName', value: 'Test Root CA' }]);
  caCert.setIssuer(caCert.subject.attributes);
  caCert.setExtensions([
    { name: 'basicConstraints', cA: true },
    { name: 'keyUsage', keyCertSign: true, cRLSign: true },
  ]);
  caCert.sign(caKeys.privateKey, forge.md.sha256.create());
  const server = issueCertificate({
    caCert,
    caKey: caKeys.privateKey,
    commonName: 'localhost',
    server: true,
  });
  const client = issueCertificate({
    caCert,
    caKey: caKeys.privateKey,
    commonName: 'yuna-client',
    server: false,
  });
  const mismatch = forge.pki.rsa.generateKeyPair(2048);
  const signing = forge.pki.rsa.generateKeyPair(2048);
  return {
    caPem: forge.pki.certificateToPem(caCert),
    caKeyPem: forge.pki.privateKeyToPem(caKeys.privateKey),
    serverCertPem: server.certPem,
    serverKeyPem: server.keyPem,
    clientCertPem: client.certPem,
    clientKeyPem: client.keyPem,
    mismatchKeyPem: forge.pki.privateKeyToPem(mismatch.privateKey),
    privateKeyPem: forge.pki.privateKeyToPem(signing.privateKey),
    encryptedPrivateKeyPem: forge.pki.encryptRsaPrivateKey(
      signing.privateKey,
      'test-passphrase',
    ),
  };
};
