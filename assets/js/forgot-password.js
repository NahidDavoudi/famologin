/**
 * 3-Step SMS OTP password-reset flow for the unified Famo login page.
 *
 * Backend contract (already implemented in the API):
 *   1. POST /auth/password/forgot  { phone, username? }  -> { message, expires_in }
 *   2. POST /auth/password/verify  { phone, code, username? } -> { reset_token, expires_in }
 *   3. POST /auth/password/reset   { token, new_password } -> { message }
 *
 * The reset token lives exclusively in JS memory — never in URLs or Web Storage.
 * Pure helpers are exported for deterministic unit tests; initForgotPassword()
 * wires the DOM and is only invoked from login.js.
 */

import {
    extractOtpDigits,
    formatWaitDuration,
    normalizeDigits,
    toPersianDigits,
} from './admin-2fa-helpers.js';

const OTP_LENGTH = 6;
const RESEND_COOLDOWN_SECONDS = 60;

export function createForgotState() {
    return {
        step: 1,
        phone: '',
        username: '',
        resetToken: null,
        cooldownUntilMs: 0,
    };
}

/**
 * Normalize Iranian mobile input: Persian/Arabic digits, +98/0098/98 prefixes.
 */
export function normalizePhoneInput(raw) {
    const ascii = normalizeDigits(raw || '').replace(/[\s\-()]+/g, '');
    if (ascii.startsWith('+98')) return '0' + ascii.slice(3);
    if (ascii.startsWith('0098')) return '0' + ascii.slice(4);
    if (/^98\d{10}$/.test(ascii)) return '0' + ascii.slice(2);
    return ascii;
}

export function validateForgotPhone({ phone, username = '', requireUsername = false }) {
    const normalizedPhone = normalizePhoneInput(phone);
    const cleanUsername = String(username || '').trim();
    const errors = {};

    if (!normalizedPhone) {
        errors.phone = 'لطفاً شماره موبایل خود را وارد کنید.';
    } else if (!/^09\d{9}$/.test(normalizedPhone)) {
        errors.phone = 'شماره موبایل معتبر نیست (مثال: 09123456789).';
    }

    if (requireUsername && !cleanUsername) {
        errors.username = 'برای تشخیص حساب در شماره‌های مشترک، نام کاربری را وارد کنید.';
    }

    return {
        valid: Object.keys(errors).length === 0,
        errors,
        payload: {
            phone: normalizedPhone,
            ...(cleanUsername ? { username: cleanUsername } : {}),
        },
    };
}

export function validateForgotCode({ code }) {
    const normalized = extractOtpDigits(code, OTP_LENGTH);
    const errors = {};

    if (!normalized) {
        errors.code = 'کد تأیید پیامکی را وارد کنید.';
    } else if (normalized.length < OTP_LENGTH) {
        errors.code = 'کد تأیید باید ۶ رقم باشد.';
    }

    return { valid: Object.keys(errors).length === 0, errors, code: normalized };
}

export function validateForgotNewPassword({ newPassword, confirmPassword }) {
    const pass = String(newPassword ?? '');
    const confirm = String(confirmPassword ?? '');
    const errors = {};

    if (!pass) {
        errors.newPassword = 'رمز عبور جدید را وارد کنید.';
    } else if (pass.length < 4) {
        errors.newPassword = 'رمز عبور باید حداقل ۴ کاراکتر باشد.';
    }

    if (!confirm) {
        errors.confirmPassword = 'تکرار رمز عبور را وارد کنید.';
    } else if (pass !== confirm) {
        errors.confirmPassword = 'رمز عبور و تکرار آن یکسان نیستند.';
    }

    return { valid: Object.keys(errors).length === 0, errors, newPassword: pass };
}

/**
 * Backend error codes hinting a shared phone that needs a username to disambiguate.
 * The API currently answers shared phones with a uniform response, so this is a
 * defensive path kept aligned with the dashboard implementation.
 */
export function shouldRevealUsernameField(error) {
    if (!error) return false;
    const code = String(error.code || '').toUpperCase();
    const msg = String(error.message || '');
    if ([
        'AMBIGUOUS_PHONE',
        'MULTIPLE_ACCOUNTS',
        'SHARED_PHONE',
        'USERNAME_REQUIRED',
        'ACCOUNT_DISAMBIGUATION_REQUIRED',
    ].includes(code)) {
        return true;
    }
    return /مشترک|چند حساب|نام کاربری/.test(msg);
}

/**
 * Map API errors into calm, actionable Persian messages without leaking secrets.
 */
export function mapForgotError(error) {
    if (!error) return 'خطایی رخ داد. دوباره تلاش کنید.';

    const status = Number(error.status || 0);
    const code = String(error.code || '').toUpperCase();
    const retryAfter = Number(error.retryAfter ?? 0) || 0;

    if (code === 'OTP_MAX_ATTEMPTS') {
        return 'تعداد تلاش‌های مجاز برای وارد کردن کد به پایان رسیده است. لطفاً کد جدید درخواست کنید.';
    }

    if (code === 'INVALID_RESET_TOKEN') {
        return 'نشست بازیابی منقضی یا نامعتبر است. لطفاً فرآیند بازیابی را از ابتدا شروع کنید.';
    }

    if (status === 429 || code === 'RATE_LIMITED' || code === 'TOO_MANY_REQUESTS') {
        return retryAfter > 0
            ? `تعداد درخواست‌ها بیش از حد مجاز است. لطفاً ${formatWaitDuration(retryAfter)} دیگر دوباره تلاش کنید.`
            : 'تعداد درخواست‌ها بیش از حد مجاز است. لطفاً کمی صبر کنید و دوباره تلاش کنید.';
    }

    if (status === 503 || code === 'SERVICE_UNAVAILABLE' || code === 'SMS_UNAVAILABLE' || code === 'OTP_SERVICE_UNAVAILABLE') {
        return 'سرویس ارسال پیامک موقتاً در دسترس نیست. لطفاً دقایقی دیگر دوباره تلاش کنید.';
    }

    if (status === 401) {
        return error.message || 'کد تأیید نامعتبر یا منقضی شده است.';
    }

    if (code === 'NETWORK_ERROR' || error.name === 'TypeError') {
        return 'برقراری ارتباط با سرور ناموفق بود. اتصال اینترنت خود را بررسی کنید.';
    }

    return error.message || 'خطایی رخ داد. دوباره تلاش کنید.';
}

/** MM:SS countdown rendering (OTP expiry / reset-token window). */
export function formatCountdown(totalSeconds) {
    const safe = Math.max(0, Math.floor(Number(totalSeconds) || 0));
    const mins = Math.floor(safe / 60);
    const secs = safe % 60;
    return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

/**
 * Wire the forgot-password panel. Returns { begin, reset }.
 *
 * @param {object} deps
 * @param {(mode: string, options?: object) => void} deps.setMode  login.js mode switcher
 * @param {(title?: string, subtitle?: string) => void} deps.setTitle  card title/subtitle setter
 * @param {(message: string) => void} deps.showGlobalSuccess  page-level success banner
 */
export function initForgotPassword(deps) {
    const $ = (id) => document.getElementById(id);

    const container = $('forgotContainer');
    if (!container || container.dataset.forgotInitialized === '1') {
        return { begin() {}, reset() {} };
    }
    container.dataset.forgotInitialized = '1';

    const indicators = [$('forgotStepInd1'), $('forgotStepInd2'), $('forgotStepInd3')];
    const forms = [$('forgotStep1Form'), $('forgotStep2Form'), $('forgotStep3Form')];
    const errorBox = $('forgotError');
    const errorText = $('forgotErrorText');
    const infoBox = $('forgotInfo');
    const infoText = $('forgotInfoText');

    const phoneInput = $('forgotPhone');
    const usernameGroup = $('forgotUsernameGroup');
    const usernameInput = $('forgotUsername');
    const toggleUsernameBtn = $('toggleForgotUsername');
    const backToLoginBtn = $('forgotBackToLogin');
    const sendBtn = forms[0] ? forms[0].querySelector('button[type="submit"]') : null;

    const phoneMask = $('forgotPhoneMask');
    const otpCountdownEl = $('forgotOtpCountdown');
    const otpGroup = $('forgotOtpGroup');
    const otpInputs = Array.from(container.querySelectorAll('.forgot-otp-digit'));
    const verifyBtn = forms[1] ? forms[1].querySelector('button[type="submit"]') : null;
    const resendBtn = $('forgotResendBtn');
    const changePhoneBtn = $('forgotChangePhoneBtn');

    const newPasswordInput = $('forgotNewPassword');
    const confirmPasswordInput = $('forgotConfirmPassword');
    const resetCountdownEl = $('forgotResetCountdown');
    const resetBtn = forms[2] ? forms[2].querySelector('button[type="submit"]') : null;

    const entryLink = $('forgotPasswordLink');

    let state = createForgotState();
    let lastAutoCode = null;
    let isSendInFlight = false;
    let isVerifyInFlight = false;
    let isResetInFlight = false;

    let otpTimerId = null;
    let resetTimerId = null;
    let cooldownTimerId = null;

    const transport = {
        forgotPassword: (payload) => deps.transport.forgotPassword(payload),
        verifyResetCode: (payload) => deps.transport.verifyResetCode(payload),
        resetPassword: (payload) => deps.transport.resetPassword(payload),
    };

    /* ── Banners ── */

    function showError(message) {
        if (infoBox) infoBox.classList.add('hidden');
        if (errorBox) {
            errorText.textContent = message;
            errorBox.classList.remove('hidden');
            errorBox.focus();
        }
    }

    function showInfo(message) {
        if (errorBox) errorBox.classList.add('hidden');
        if (infoBox) {
            infoText.textContent = message;
            infoBox.classList.remove('hidden');
        }
    }

    function clearBanners() {
        if (errorBox) errorBox.classList.add('hidden');
        if (infoBox) infoBox.classList.add('hidden');
    }

    /* ── Field errors (same visual pattern as login form) ── */

    function setFieldError(input, message) {
        if (!input) return;
        const group = input.closest('.input-group');
        const messageEl = group ? group.querySelector('.error-message') : null;
        if (!group || !messageEl) return;
        if (message) {
            if (!messageEl.id) messageEl.id = `${input.id || input.name}Error`;
            messageEl.textContent = message;
            group.classList.add('error');
            input.setAttribute('aria-invalid', 'true');
            input.setAttribute('aria-describedby', messageEl.id);
        } else {
            messageEl.textContent = '';
            group.classList.remove('error');
            input.removeAttribute('aria-invalid');
            input.removeAttribute('aria-describedby');
        }
    }

    function setOtpGroupError(message) {
        if (!otpGroup) return;
        const messageEl = otpGroup.querySelector('.error-message');
        if (!messageEl) return;
        if (message) {
            messageEl.textContent = message;
            otpGroup.classList.add('error');
            otpInputs.forEach((el) => el.setAttribute('aria-invalid', 'true'));
        } else {
            messageEl.textContent = '';
            otpGroup.classList.remove('error');
            otpInputs.forEach((el) => el.removeAttribute('aria-invalid'));
        }
    }

    function setBtnLoading(button, loading) {
        if (!button) return;
        button.classList.toggle('is-loading', loading);
        button.disabled = loading;
        button.setAttribute('aria-busy', loading ? 'true' : 'false');
    }

    /* ── Steps ── */

    function showStep(step) {
        state.step = step;
        forms.forEach((form, idx) => form && form.classList.toggle('hidden', idx + 1 !== step));
        indicators.forEach((ind, idx) => {
            if (!ind) return;
            const n = idx + 1;
            ind.classList.toggle('active', n === step);
            ind.classList.toggle('done', n < step);
            if (n === step) ind.setAttribute('aria-current', 'step');
            else ind.removeAttribute('aria-current');
        });

        if (step === 2 && phoneMask) {
            phoneMask.textContent = state.phone || '-';
        }
    }

    /* ── Timers ── */

    function stopOtpTimer() {
        if (otpTimerId !== null) {
            window.clearInterval(otpTimerId);
            otpTimerId = null;
        }
    }

    function stopResetTimer() {
        if (resetTimerId !== null) {
            window.clearInterval(resetTimerId);
            resetTimerId = null;
        }
    }

    function stopCooldownTimer() {
        if (cooldownTimerId !== null) {
            window.clearInterval(cooldownTimerId);
            cooldownTimerId = null;
        }
        state.cooldownUntilMs = 0;
        renderCooldown(0);
    }

    function startOtpCountdown(expiresInSeconds) {
        stopOtpTimer();
        let remaining = Math.max(1, Math.floor(Number(expiresInSeconds) || 300));
        const tick = () => {
            if (otpCountdownEl) otpCountdownEl.textContent = formatCountdown(remaining);
            if (remaining <= 0) {
                stopOtpTimer();
                return;
            }
            remaining -= 1;
        };
        tick();
        otpTimerId = window.setInterval(tick, 1000);
    }

    function startResetCountdown(expiresInSeconds) {
        stopResetTimer();
        let remaining = Math.max(1, Math.floor(Number(expiresInSeconds) || 600));
        const tick = () => {
            if (resetCountdownEl) resetCountdownEl.textContent = formatCountdown(remaining);
            if (remaining <= 0) {
                stopResetTimer();
                state.resetToken = null;
                showError('مهلت ثبت رمز جدید به پایان رسید. لطفاً فرآیند بازیابی را دوباره شروع کنید.');
                showStep(1);
                return;
            }
            remaining -= 1;
        };
        tick();
        resetTimerId = window.setInterval(tick, 1000);
    }

    function renderCooldown(leftSeconds) {
        const wait = Math.max(0, Math.ceil(Number(leftSeconds) || 0));
        if (resendBtn) {
            resendBtn.disabled = wait > 0 || isSendInFlight;
            resendBtn.textContent = wait > 0
                ? `ارسال مجدد کد (${toPersianDigits(wait)} ثانیه)`
                : 'ارسال مجدد کد';
        }
        if (sendBtn && !isSendInFlight) {
            sendBtn.disabled = wait > 0;
        }
    }

    function startCooldown(seconds) {
        stopCooldownTimer();
        const wait = Math.max(0, Math.ceil(Number(seconds) || 0));
        if (wait <= 0) return;
        state.cooldownUntilMs = Date.now() + wait * 1000;
        renderCooldown(wait);
        cooldownTimerId = window.setInterval(() => {
            const left = Math.ceil((state.cooldownUntilMs - Date.now()) / 1000);
            if (left <= 0) {
                stopCooldownTimer();
                return;
            }
            renderCooldown(left);
        }, 250);
    }

    function cooldownRemaining() {
        if (state.cooldownUntilMs <= Date.now()) return 0;
        return Math.ceil((state.cooldownUntilMs - Date.now()) / 1000);
    }

    /* ── OTP slots ── */

    function getOtpValue() {
        return otpInputs.map((el) => extractOtpDigits(el.value, 1)).join('');
    }

    function updateFilledStyles() {
        otpInputs.forEach((el) => el.classList.toggle('is-filled', el.value.length > 0));
    }

    function clearOtp() {
        otpInputs.forEach((el) => {
            el.value = '';
            el.classList.remove('is-filled');
        });
        lastAutoCode = null;
        setOtpGroupError(null);
    }

    function applyDigits(startIndex, digits) {
        const origin = digits.length >= OTP_LENGTH ? 0 : startIndex;
        let lastIndex = origin;
        for (let i = 0; i < digits.length && origin + i < OTP_LENGTH; i += 1) {
            otpInputs[origin + i].value = digits[i];
            lastIndex = origin + i;
        }
        lastAutoCode = null;
        setOtpGroupError(null);
        updateFilledStyles();

        const fullCode = getOtpValue();
        if (fullCode.length === OTP_LENGTH) {
            otpInputs[OTP_LENGTH - 1].focus();
            submitStep2({ auto: true });
            return;
        }
        otpInputs[Math.min(lastIndex + 1, OTP_LENGTH - 1)].focus();
    }

    otpInputs.forEach((input, index) => {
        input.addEventListener('input', (event) => {
            const digits = extractOtpDigits(event.target.value, OTP_LENGTH);
            if (!digits) {
                input.value = '';
                lastAutoCode = null;
                updateFilledStyles();
                return;
            }
            if (digits.length > 1) {
                applyDigits(index, digits);
                return;
            }
            input.value = digits;
            lastAutoCode = null;
            setOtpGroupError(null);
            updateFilledStyles();
            const fullCode = getOtpValue();
            if (fullCode.length === OTP_LENGTH) {
                submitStep2({ auto: true });
            } else if (index < OTP_LENGTH - 1) {
                otpInputs[index + 1].focus();
            }
        });

        input.addEventListener('keydown', (event) => {
            if (event.key === 'Backspace') {
                if (input.value) {
                    input.value = '';
                    lastAutoCode = null;
                    updateFilledStyles();
                    event.preventDefault();
                } else if (index > 0) {
                    otpInputs[index - 1].value = '';
                    lastAutoCode = null;
                    updateFilledStyles();
                    otpInputs[index - 1].focus();
                    event.preventDefault();
                }
                return;
            }
            if (event.key === 'ArrowLeft' && index > 0) {
                event.preventDefault();
                otpInputs[index - 1].focus();
                return;
            }
            if (event.key === 'ArrowRight' && index < OTP_LENGTH - 1) {
                event.preventDefault();
                otpInputs[index + 1].focus();
                return;
            }
            if (event.key === 'Home') {
                event.preventDefault();
                otpInputs[0].focus();
                return;
            }
            if (event.key === 'End') {
                event.preventDefault();
                otpInputs[OTP_LENGTH - 1].focus();
            }
        });

        input.addEventListener('paste', (event) => {
            const pasted = event.clipboardData ? event.clipboardData.getData('text') : '';
            const digits = extractOtpDigits(pasted, OTP_LENGTH);
            if (!digits) return;
            event.preventDefault();
            applyDigits(index, digits);
        });

        input.addEventListener('focus', () => input.select());
    });

    /* ── Step 1: request OTP ── */

    function revealUsernameField(focus = false) {
        if (usernameGroup) usernameGroup.classList.remove('hidden');
        if (toggleUsernameBtn) toggleUsernameBtn.setAttribute('aria-expanded', 'true');
        if (focus && usernameInput) usernameInput.focus();
    }

    async function submitStep1() {
        if (isSendInFlight) return;
        clearBanners();

        const check = validateForgotPhone({
            phone: phoneInput ? phoneInput.value : '',
            username: usernameInput ? usernameInput.value : '',
            requireUsername: false,
        });
        setFieldError(phoneInput, check.errors.phone || null);
        setFieldError(usernameInput, check.errors.username || null);
        if (!check.valid) {
            const firstInvalid = check.errors.phone ? phoneInput : usernameInput;
            if (firstInvalid) firstInvalid.focus();
            return;
        }

        isSendInFlight = true;
        setBtnLoading(sendBtn, true);

        try {
            const data = await transport.forgotPassword(check.payload);
            state.phone = check.payload.phone;
            state.username = check.payload.username || '';
            isSendInFlight = false;
            setBtnLoading(sendBtn, false);

            showStep(2);
            startOtpCountdown(Number(data.expires_in) || 300);
            startCooldown(RESEND_COOLDOWN_SECONDS);
            showInfo(data.message || 'در صورت وجود حساب کاربری فعال، کد تأیید به شماره موبایل شما ارسال شد.');
            if (otpInputs[0]) otpInputs[0].focus();
        } catch (error) {
            isSendInFlight = false;
            setBtnLoading(sendBtn, false);
            if (shouldRevealUsernameField(error)) {
                revealUsernameField(true);
            }
            showError(mapForgotError(error));
            const retry = Number(error && error.retryAfter) || 0;
            if ((error && error.status) === 429 && retry > 0) {
                startCooldown(retry);
            }
        }
    }

    /* ── Step 2: verify OTP ── */

    async function submitStep2({ auto = false } = {}) {
        if (isVerifyInFlight) return;

        const code = getOtpValue();
        const check = validateForgotCode({ code });
        if (!check.valid) {
            setOtpGroupError(check.errors.code);
            const firstEmpty = otpInputs.find((el) => !el.value) || otpInputs[0];
            if (firstEmpty) firstEmpty.focus();
            return;
        }
        if (auto && lastAutoCode === check.code) return;
        setOtpGroupError(null);
        lastAutoCode = check.code;

        isVerifyInFlight = true;
        setBtnLoading(verifyBtn, true);

        try {
            const data = await transport.verifyResetCode({
                phone: state.phone,
                code: check.code,
                username: state.username,
            });
            if (!data.reset_token) {
                throw new Error('توکن بازیابی از سرور دریافت نشد.');
            }
            state.resetToken = String(data.reset_token);
            isVerifyInFlight = false;
            setBtnLoading(verifyBtn, false);
            stopOtpTimer();
            clearOtp();
            clearBanners();
            showStep(3);
            startResetCountdown(Number(data.expires_in) || 600);
            if (newPasswordInput) newPasswordInput.focus();
        } catch (error) {
            isVerifyInFlight = false;
            setBtnLoading(verifyBtn, false);
            clearOtp();
            showError(mapForgotError(error));
            const retry = Number(error && error.retryAfter) || 0;
            if ((error && error.status) === 429 && retry > 0) {
                startCooldown(retry);
            }
        }
    }

    /* ── Step 3: set new password ── */

    async function submitStep3() {
        if (isResetInFlight) return;
        clearBanners();

        const check = validateForgotNewPassword({
            newPassword: newPasswordInput ? newPasswordInput.value : '',
            confirmPassword: confirmPasswordInput ? confirmPasswordInput.value : '',
        });
        setFieldError(newPasswordInput, check.errors.newPassword || null);
        setFieldError(confirmPasswordInput, check.errors.confirmPassword || null);
        if (!check.valid) {
            const firstInvalid = check.errors.newPassword ? newPasswordInput : confirmPasswordInput;
            if (firstInvalid) firstInvalid.focus();
            return;
        }

        if (!state.resetToken) {
            showError('نشست بازیابی معتبر نیست. لطفاً مجدداً کد تأیید درخواست کنید.');
            showStep(1);
            return;
        }

        isResetInFlight = true;
        setBtnLoading(resetBtn, true);

        try {
            const data = await transport.resetPassword({
                token: state.resetToken,
                new_password: check.newPassword,
            });
            isResetInFlight = false;
            setBtnLoading(resetBtn, false);
            stopResetTimer();

            const phone = state.phone;
            reset();
            if (typeof deps.setMode === 'function') deps.setMode('login');
            // Show the banner AFTER setMode('login') — setMode clears page banners.
            if (typeof deps.showGlobalSuccess === 'function') {
                deps.showGlobalSuccess(
                    (data && data.message) || 'رمز عبور جدید با موفقیت ثبت شد. اکنون می‌توانید وارد شوید.',
                );
            }
            const loginUsername = document.getElementById('loginUsername');
            if (loginUsername && phone) loginUsername.value = phone;
        } catch (error) {
            isResetInFlight = false;
            setBtnLoading(resetBtn, false);
            showError(mapForgotError(error));
            if (error && String(error.code || '').toUpperCase() === 'INVALID_RESET_TOKEN') {
                state.resetToken = null;
                showStep(1);
            }
        }
    }

    /* ── Wiring ── */

    if (forms[0]) {
        forms[0].addEventListener('submit', (event) => {
            event.preventDefault();
            submitStep1();
        });
    }
    if (forms[1]) {
        forms[1].addEventListener('submit', (event) => {
            event.preventDefault();
            submitStep2({ auto: false });
        });
    }
    if (forms[2]) {
        forms[2].addEventListener('submit', (event) => {
            event.preventDefault();
            submitStep3();
        });
    }

    if (backToLoginBtn) {
        backToLoginBtn.addEventListener('click', () => {
            reset();
            if (typeof deps.setMode === 'function') deps.setMode('login');
        });
    }

    if (changePhoneBtn) {
        changePhoneBtn.addEventListener('click', () => {
            clearBanners();
            stopOtpTimer();
            state.resetToken = null;
            showStep(1);
            if (phoneInput) phoneInput.focus();
        });
    }

    if (resendBtn) {
        resendBtn.addEventListener('click', async () => {
            if (isSendInFlight || cooldownRemaining() > 0) return;
            clearBanners();
            isSendInFlight = true;
            renderCooldown(cooldownRemaining());

            try {
                const payload = { phone: state.phone };
                if (state.username) payload.username = state.username;
                const data = await transport.forgotPassword(payload);
                isSendInFlight = false;
                clearOtp();
                startOtpCountdown(Number(data.expires_in) || 300);
                startCooldown(RESEND_COOLDOWN_SECONDS);
                showInfo('کد تأیید جدید ارسال شد.');
            } catch (error) {
                isSendInFlight = false;
                renderCooldown(cooldownRemaining());
                showError(mapForgotError(error));
                const retry = Number(error && error.retryAfter) || 0;
                if ((error && error.status) === 429 && retry > 0) {
                    startCooldown(retry);
                }
            }
        });
    }

    if (toggleUsernameBtn) {
        toggleUsernameBtn.addEventListener('click', () => {
            const isHidden = usernameGroup ? usernameGroup.classList.contains('hidden') : false;
            if (isHidden) {
                revealUsernameField(true);
            } else {
                if (usernameGroup) usernameGroup.classList.add('hidden');
                toggleUsernameBtn.setAttribute('aria-expanded', 'false');
            }
        });
    }

    if (entryLink) {
        entryLink.addEventListener('click', () => {
            if (typeof deps.setMode === 'function') deps.setMode('forgot');
        });
    }

    container.querySelectorAll('.password-toggle').forEach((button) => {
        button.addEventListener('click', () => {
            const targetId = button.dataset.passwordTarget;
            const input = targetId ? document.getElementById(targetId) : null;
            if (!input) return;
            const icon = button.querySelector('img');
            const reveal = input.type === 'password';
            input.type = reveal ? 'text' : 'password';
            button.setAttribute('aria-pressed', reveal ? 'true' : 'false');
            button.setAttribute('aria-label', reveal ? 'مخفی کردن رمز عبور' : 'نمایش رمز عبور');
            if (icon && typeof window.FAMO_ASSET === 'function') {
                icon.src = reveal ? window.FAMO_ASSET('svg/eye-open.svg') : window.FAMO_ASSET('svg/eye-closed.svg');
            }
        });
    });

    function reset() {
        stopOtpTimer();
        stopResetTimer();
        stopCooldownTimer();
        state = createForgotState();
        lastAutoCode = null;
        isSendInFlight = false;
        isVerifyInFlight = false;
        isResetInFlight = false;

        forms.forEach((form) => form && form.reset());
        clearOtp();
        clearBanners();
        setFieldError(phoneInput, null);
        setFieldError(usernameInput, null);
        setFieldError(newPasswordInput, null);
        setFieldError(confirmPasswordInput, null);
        if (usernameGroup) usernameGroup.classList.add('hidden');
        if (toggleUsernameBtn) toggleUsernameBtn.setAttribute('aria-expanded', 'false');
        if (otpCountdownEl) otpCountdownEl.textContent = formatCountdown(300);
        if (resetCountdownEl) resetCountdownEl.textContent = formatCountdown(600);
        showStep(1);
    }

    function begin() {
        reset();
        if (typeof deps.setTitle === 'function') {
            deps.setTitle('بازیابی رمز عبور', 'در سه مرحله کوتاه رمز عبور خود را بازنشانی کنید.');
        }
        if (phoneInput) phoneInput.focus();
    }

    return { begin, reset };
}
