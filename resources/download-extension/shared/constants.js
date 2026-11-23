(function (global) {
  'use strict';

  var YunaBridgeConstants = {
    ports: [17832, 17833, 17834, 17835, 17836],
    protocol: 'yuna-download-bridge.v2',
    schemes: ['http:', 'https:', 'ftp:', 'magnet:'],
    nativeHostName: 'com.yuna.download_host',
    nativeProtocolVersion: 1,
    nativePingTimeoutMs: 2500,
    nativeSubmitTimeoutMs: 15000,
    pairingPollMs: 1000,
    pairingTimeoutMs: 125000,
    reconnectBaseMs: 2000,
    reconnectMaxMs: 60000,
    storageDefaults: {
      bridgePort: 17832,
      token: '',
      clientId: '',
      installationId: '',
      autoIntercept: false,
      mediaAutoDetect: true,
      preferNative: true,
      allowPrivate: false,
      remoteUrl: '',
      remotePairingCode: '',
      remoteCredential: null,
      remoteInstanceId: '',
      lastError: '',
    },
  };

  global.YunaBridgeConstants = YunaBridgeConstants;
})(globalThis);
