/** TOTP 登录页面 HTML 模板（内嵌以避免生产构建静态资源丢失） */
export const totpLoginPageHtml = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Yuna - 安全验证</title>
  <style>
    * { margin: 0; padding: 0; box-sizing: border-box; }
    body {
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'PingFang SC', 'Microsoft YaHei', sans-serif;
      background: #f5f5f5;
      display: flex;
      justify-content: center;
      align-items: center;
      min-height: 100vh;
    }
    .container {
      background: #fff;
      border-radius: 12px;
      padding: 40px;
      box-shadow: 0 2px 12px rgba(0, 0, 0, 0.1);
      width: 100%;
      max-width: 400px;
    }
    h1 { font-size: 24px; margin-bottom: 8px; color: #333; }
    p { font-size: 14px; color: #666; margin-bottom: 24px; }
    .input-group { margin-bottom: 20px; }
    label { display: block; font-size: 14px; color: #333; margin-bottom: 6px; }
    input {
      width: 100%;
      padding: 12px;
      border: 1px solid #ddd;
      border-radius: 8px;
      font-size: 24px;
      text-align: center;
      letter-spacing: 8px;
      outline: none;
      transition: border-color 0.2s;
    }
    input:focus { border-color: #1677ff; }
    button {
      width: 100%;
      padding: 12px;
      background: #1677ff;
      color: #fff;
      border: none;
      border-radius: 8px;
      font-size: 16px;
      cursor: pointer;
      transition: background 0.2s;
    }
    button:hover { background: #4096ff; }
    button:disabled { background: #ccc; cursor: not-allowed; }
    .msg { font-size: 14px; margin-top: 12px; display: none; }
    .msg.error { color: #ff4d4f; }
    .msg.success { color: #52c41a; }
  </style>
</head>
<body>
  <div class="container">
    <h1>Yuna 安全验证</h1>
    <p>请输入 Google Authenticator 中的 6 位验证码</p>
    <div class="input-group">
      <label for="token">验证码</label>
      <input id="token" type="text" inputmode="numeric" pattern="[0-9]*" maxlength="6" autocomplete="one-time-code" placeholder="000000" />
    </div>
    <button id="submitBtn" type="button">验证</button>
    <div id="errorMsg" class="msg error"></div>
    <div id="successMsg" class="msg success"></div>
  </div>
  <script>
    (function () {
      var redirectUrl = new URLSearchParams(window.location.search).get('redirect') || '/manage';
      var tokenInput = document.getElementById('token');
      var submitBtn = document.getElementById('submitBtn');
      var errorMsg = document.getElementById('errorMsg');
      var successMsg = document.getElementById('successMsg');

      async function verifyToken() {
        var token = tokenInput.value.trim();

        if (token.length !== 6) {
          errorMsg.textContent = '请输入 6 位验证码';
          errorMsg.style.display = 'block';
          successMsg.style.display = 'none';
          return;
        }

        errorMsg.style.display = 'none';
        successMsg.style.display = 'none';
        submitBtn.disabled = true;
        submitBtn.textContent = '验证中...';

        try {
          var res = await fetch('/auth/totp/validate', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ token: token })
          });

          if (res.ok) {
            successMsg.textContent = '验证成功，正在跳转...';
            successMsg.style.display = 'block';
            setTimeout(function () { window.location.href = redirectUrl; }, 500);
          } else {
            var data = await res.json();
            errorMsg.textContent = data.message || '验证码无效，请重试';
            errorMsg.style.display = 'block';
            submitBtn.disabled = false;
            submitBtn.textContent = '验证';
          }
        } catch (err) {
          errorMsg.textContent = '网络错误，请稍后重试';
          errorMsg.style.display = 'block';
          submitBtn.disabled = false;
          submitBtn.textContent = '验证';
        }
      }

      submitBtn.addEventListener('click', verifyToken);
      tokenInput.addEventListener('keydown', function (e) {
        if (e.key === 'Enter') verifyToken();
      });
    })();
  </script>
</body>
</html>`;
