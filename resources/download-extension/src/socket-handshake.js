(function (global) {
  'use strict';

  var secure = global.YunaSecureBridge || {};
  var mbp1 = global.YunaMbp1 || {};

  /**
   * 编码 UTF-8 字符串
   * @param {string} value 文本
   * @returns {Uint8Array} 字节
   */
  function utf8(value) {
    return new TextEncoder().encode(value);
  }

  /**
   * 字节转十六进制
   * @param {Uint8Array} bytes 字节
   * @returns {string} 十六进制
   */
  function toHex(bytes) {
    var out = '';
    for (var index = 0; index < bytes.length; index += 1) {
      out += bytes[index].toString(16).padStart(2, '0');
    }
    return out;
  }

  /**
   * 创建本地桥安全会话
   * @param {object} options 配置
   * @returns {object} 会话
   */
  function createSession(options) {
    var sealer = null;
    var opener = null;
    var context = null;
    var authenticated = false;

    /**
     * 处理文本握手帧
     * @param {object} frame 握手帧
     * @returns {Promise<object>} 处理结果
     */
    async function handle(frame) {
      if (frame.type === 'secureError') {
        return { error: frame.code || 'auth-failed' };
      }
      if (frame.type === 'secureChallenge') {
        var group = secure.EDWARDS25519_GROUP;
        var nonce = String(frame.pairNonce || '');
        var digest = toHex(secure.sha256(utf8(options.config.token)));
        var w = secure.deriveW(digest, nonce, group.order);
        var x = secure.drawScalar(group.order, secure.randomBytes);
        var pA = secure.computePublicA(w, x);
        context = {
          w: w,
          x: x,
          pA: pA,
          aId: secure.buildAId({
            browser: options.browser,
            verifiedOrigin: options.origin,
            extensionId: options.extensionId,
            clientInstallationId: options.config.installationId,
          }),
          bId: secure.buildBId(String(frame.instanceId || '')),
          aad: secure.buildAad({
            protocolVersion: 2,
            pairNonce: nonce,
            bindingKey: utf8(options.config.clientId),
            digest: secure.sha256(utf8(options.origin)),
          }),
          cB: null,
        };
        options.sendText({ type: 'securePakeA', share: secure.toBase64Url(pA) });
        return {};
      }
      if (frame.type === 'securePakeB') {
        if (!context) {
          return { error: 'handshake-missing' };
        }
        var pB = secure.fromBase64Url(String(frame.share || ''));
        var shared = secure.sharedFromA({
          w: context.w,
          x: context.x,
          peerShare: pB,
        });
        var tt = secure.buildTT({
          aId: context.aId,
          bId: context.bId,
          pA: context.pA,
          pB: pB,
          sharedSecret: shared,
          w: context.w,
        });
        var keys = secure.keySchedule(tt, context.aad);
        var macs = secure.confirmationMacs(keys.KcA, keys.KcB, tt);
        var traffic = secure.pairTrafficKeys(keys.Ke);
        context.cB = macs.cB;
        sealer = mbp1.createSealer({
          key: traffic.kC2S,
          direction: secure.DIR_C2S,
          clientId: options.config.clientId,
        });
        opener = mbp1.createOpener({
          key: traffic.kS2C,
          direction: secure.DIR_S2C,
          clientId: options.config.clientId,
        });
        options.sendText({
          type: 'secureConfirmA',
          mac: secure.toBase64Url(macs.cA),
        });
        return {};
      }
      if (frame.type === 'secureConfirmB') {
        var expected = secure.fromBase64Url(String(frame.mac || ''));
        var proof = context && context.cB;
        if (!proof || expected.length !== proof.length) {
          return { error: 'confirmation-failed' };
        }
        var diff = 0;
        for (var index = 0; index < proof.length; index += 1) {
          diff |= proof[index] ^ expected[index];
        }
        if (diff !== 0) {
          return { error: 'confirmation-failed' };
        }
        authenticated = true;
        return { authenticated: true };
      }
      return {};
    }

    /**
     * 加密业务帧
     * @param {object} frame 业务帧
     * @returns {Promise<Uint8Array>} 密文
     */
    async function seal(frame) {
      if (!sealer) {
        throw new Error('ws-secure-unavailable');
      }
      return sealer.seal(utf8(JSON.stringify(frame)));
    }

    /**
     * 解密业务帧
     * @param {Uint8Array} data 密文
     * @returns {Promise<object>} 业务帧
     */
    async function open(data) {
      if (!opener) {
        throw new Error('ws-secure-unavailable');
      }
      var plaintext = await opener.open(data);
      return JSON.parse(new TextDecoder().decode(plaintext));
    }

    return {
      handle: handle,
      seal: seal,
      open: open,
      isAuthenticated: function () {
        return authenticated;
      },
    };
  }

  global.YunaSocketHandshake = { createSession: createSession };
})(globalThis);
