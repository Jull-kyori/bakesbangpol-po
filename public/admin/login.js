(function () {
  const $ = (id) => document.getElementById(id);
  const loginForm = $('form');
  const otpForm = $('otp-form');
  const submitButton = $('login-submit');
  const submitLabel = $('login-submit-label');
  const spinner = $('login-spinner');
  const loading = $('login-loading');
  const passwordInput = $('password');
  const usernameInput = $('username');
  const passwordToggle = $('password-toggle');
  const errorBox = $('error');
  const otpError = $('otp-error');
  const otpCode = $('otp-code');
  const otpSubmit = $('otp-submit');
  const otpSubmitLabel = $('otp-submit-label');
  const otpResend = $('otp-resend');
  const otpTimer = $('otp-timer');
  const SUBMIT_LABEL = 'Kirim kode OTP ke email';

  let challengeId = '';
  let expiresAt = 0;
  let timerId = 0;
  let resendUntil = 0;

  document.querySelectorAll('[data-login-year]').forEach((element) => {
    element.textContent = new Date().getFullYear();
  });

  passwordToggle.addEventListener('click', () => {
    const visible = passwordInput.type === 'password';
    passwordInput.type = visible ? 'text' : 'password';
    passwordToggle.setAttribute('aria-pressed', String(visible));
    passwordToggle.setAttribute('aria-label', visible ? 'Sembunyikan password' : 'Tampilkan password');
    passwordInput.focus();
  });

  function showError(box, message) {
    box.textContent = message;
    box.classList.remove('hidden');
  }

  async function postJson(url, body) {
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    });
    let data = {};
    try { data = await response.json(); } catch { /* respons bukan JSON */ }
    if (!response.ok) throw new Error(data.error || 'Permintaan gagal. Silakan coba lagi.');
    return data;
  }

  function tick() {
    const now = Date.now();
    const left = Math.max(0, Math.ceil((expiresAt - now) / 1000));
    otpTimer.textContent = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`;
    const wait = Math.max(0, Math.ceil((resendUntil - now) / 1000));
    otpResend.disabled = wait > 0;
    otpResend.textContent = wait > 0 ? `Kirim ulang kode (${wait} dtk)` : 'Kirim ulang kode';
    if (left === 0) {
      showError(otpError, 'Kode OTP telah kedaluwarsa. Silakan kirim ulang kode.');
      otpSubmit.disabled = true;
    }
    if (left === 0 && wait === 0) clearInterval(timerId);
  }

  function enterOtpStep(data) {
    challengeId = data.challengeId;
    expiresAt = Date.now() + Number(data.expiresInSeconds || 300) * 1000;
    resendUntil = Date.now() + 60 * 1000;
    $('otp-email-hint').textContent = data.emailHint || 'email terdaftar';
    loginForm.classList.add('hidden');
    otpForm.classList.remove('hidden');
    otpError.classList.add('hidden');
    otpSubmit.disabled = false;
    otpCode.value = '';
    otpCode.focus();
    clearInterval(timerId);
    tick();
    timerId = setInterval(tick, 1000);
  }

  async function requestOtp() {
    return postJson('/api/login/request', {
      username: usernameInput.value,
      password: passwordInput.value
    });
  }

  loginForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    errorBox.classList.add('hidden');
    submitButton.disabled = true;
    submitLabel.textContent = 'Memeriksa kredensial...';
    spinner.classList.remove('hidden');
    try {
      enterOtpStep(await requestOtp());
    } catch (exception) {
      showError(errorBox, exception.message);
    } finally {
      submitButton.disabled = false;
      submitLabel.textContent = SUBMIT_LABEL;
      spinner.classList.add('hidden');
    }
  });

  otpCode.addEventListener('input', () => {
    otpCode.value = otpCode.value.replace(/\D/g, '').slice(0, 6);
  });

  otpForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    otpError.classList.add('hidden');
    otpSubmit.disabled = true;
    otpSubmitLabel.textContent = 'Memverifikasi...';
    try {
      await postJson('/api/login/verify', { challengeId, code: otpCode.value });
      clearInterval(timerId);
      loading.classList.remove('hidden');
      loading.classList.add('flex');
      loading.setAttribute('aria-hidden', 'false');
      requestAnimationFrame(() => loading.classList.remove('opacity-0'));
      otpSubmitLabel.textContent = 'Berhasil';
      setTimeout(() => { location.href = '/admin/'; }, 900);
    } catch (exception) {
      showError(otpError, exception.message);
      otpSubmit.disabled = Date.now() >= expiresAt;
      otpSubmitLabel.textContent = 'Verifikasi & masuk';
      otpCode.select();
    }
  });

  otpResend.addEventListener('click', async () => {
    otpError.classList.add('hidden');
    otpResend.disabled = true;
    try {
      enterOtpStep(await requestOtp());
    } catch (exception) {
      showError(otpError, exception.message);
      tick();
    }
  });

  $('otp-back').addEventListener('click', () => {
    clearInterval(timerId);
    challengeId = '';
    passwordInput.value = '';
    otpForm.classList.add('hidden');
    loginForm.classList.remove('hidden');
    usernameInput.focus();
  });
})();
