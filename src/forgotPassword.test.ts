import test from 'node:test';
import assert from 'node:assert/strict';
import {
    createForgotState,
    formatCountdown,
    mapForgotError,
    normalizePhoneInput,
    shouldRevealUsernameField,
    validateForgotCode,
    validateForgotNewPassword,
    validateForgotPhone,
} from '../assets/js/forgot-password.js';
import { renderLoginPage } from './renderLoginPage.ts';

test('normalizePhoneInput converts Persian digits and +98/0098/98 prefixes', () => {
    assert.equal(normalizePhoneInput('۰۹۱۲ ۳۴۵ ۶۷۸۹'), '09123456789');
    assert.equal(normalizePhoneInput('+98 912 345 6789'), '09123456789');
    assert.equal(normalizePhoneInput('00989123456789'), '09123456789');
    assert.equal(normalizePhoneInput('989123456789'), '09123456789');
    // 10-digit local form without leading zero stays as-is; validator rejects it.
    assert.equal(normalizePhoneInput('9123456789'), '9123456789');
});

test('validateForgotPhone enforces the 09xxxxxxxxx format and optional username', () => {
    const missing = validateForgotPhone({ phone: '' });
    assert.equal(missing.valid, false);
    assert.ok(missing.errors.phone);

    const invalid = validateForgotPhone({ phone: '9123456789' });
    assert.equal(invalid.valid, false);

    const basic = validateForgotPhone({ phone: '۰۹۱۲۳۴۵۶۷۸۹' });
    assert.equal(basic.valid, true);
    assert.deepEqual(basic.payload, { phone: '09123456789' });

    const withUser = validateForgotPhone({ phone: '09123456789', username: ' ali_r ' });
    assert.equal(withUser.valid, true);
    assert.deepEqual(withUser.payload, { phone: '09123456789', username: 'ali_r' });

    const needUser = validateForgotPhone({ phone: '09123456789', username: '', requireUsername: true });
    assert.equal(needUser.valid, false);
    assert.ok(needUser.errors.username);
});

test('validateForgotCode enforces a 6-digit numeric OTP', () => {
    assert.equal(validateForgotCode({ code: '' }).valid, false);
    assert.equal(validateForgotCode({ code: '12345' }).valid, false);
    const ok = validateForgotCode({ code: '۱۲-۳۴۵۶' });
    assert.equal(ok.valid, true);
    assert.equal(ok.code, '123456');
});

test('validateForgotNewPassword enforces minimum length and confirmation match', () => {
    const empty = validateForgotNewPassword({ newPassword: '', confirmPassword: '' });
    assert.equal(empty.valid, false);
    assert.ok(empty.errors.newPassword);

    const short = validateForgotNewPassword({ newPassword: '123', confirmPassword: '123' });
    assert.equal(short.valid, false);

    const mismatch = validateForgotNewPassword({ newPassword: 'abcd', confirmPassword: 'abce' });
    assert.equal(mismatch.valid, false);
    assert.ok(mismatch.errors.confirmPassword);

    const ok = validateForgotNewPassword({ newPassword: 'secret12', confirmPassword: 'secret12' });
    assert.equal(ok.valid, true);
    assert.equal(ok.newPassword, 'secret12');
});

test('mapForgotError renders rate limit, service outage, and fallback messages', () => {
    const rate = mapForgotError({ status: 429, code: 'RATE_LIMITED', retryAfter: 45 });
    assert.match(rate, /۴۵ ثانیه/);

    const rateNoHint = mapForgotError({ status: 429, code: 'RATE_LIMITED' });
    assert.match(rateNoHint, /بیش از حد مجاز/);

    const outage = mapForgotError({ status: 503, code: 'OTP_SERVICE_UNAVAILABLE' });
    assert.match(outage, /موقتاً در دسترس نیست/);

    const maxAttempts = mapForgotError({ status: 429, code: 'OTP_MAX_ATTEMPTS' });
    assert.match(maxAttempts, /کد جدید درخواست کنید/);

    const invalidToken = mapForgotError({ status: 401, code: 'INVALID_RESET_TOKEN' });
    assert.match(invalidToken, /از ابتدا شروع کنید/);

    const otpInvalid = mapForgotError({ status: 401, code: 'OTP_INVALID', message: 'کد تأیید نامعتبر یا منقضی شده است' });
    assert.equal(otpInvalid, 'کد تأیید نامعتبر یا منقضی شده است');

    const network = mapForgotError(new TypeError('Failed to fetch'));
    assert.match(network, /اتصال اینترنت/);

    assert.match(mapForgotError(null), /خطایی رخ داد/);
});

test('shouldRevealUsernameField reacts to shared-phone codes and messages', () => {
    assert.equal(shouldRevealUsernameField({ code: 'AMBIGUOUS_PHONE' }), true);
    assert.equal(shouldRevealUsernameField({ code: 'X', message: 'این شماره بین چند حساب مشترک است' }), true);
    assert.equal(shouldRevealUsernameField({ code: 'OTP_INVALID' }), false);
    assert.equal(shouldRevealUsernameField(null), false);
});

test('formatCountdown renders MM:SS reliably', () => {
    assert.equal(formatCountdown(300), '05:00');
    assert.equal(formatCountdown(65), '01:05');
    assert.equal(formatCountdown(0), '00:00');
    assert.equal(formatCountdown(-10), '00:00');
});

test('createForgotState keeps the reset token in memory-only state', () => {
    const state = createForgotState();
    assert.equal(state.step, 1);
    assert.equal(state.phone, '');
    assert.equal(state.username, '');
    assert.equal(state.resetToken, null);
    assert.equal(state.cooldownUntilMs, 0);
});

test('renderLoginPage includes the forgot-password entry link and the 3-step panel', () => {
    const html = renderLoginPage({ env: {} });

    for (const id of [
        'forgotPasswordLink',
        'forgotContainer',
        'forgotStepInd1',
        'forgotStepInd2',
        'forgotStepInd3',
        'forgotStep1Form',
        'forgotStep2Form',
        'forgotStep3Form',
        'forgotPhone',
        'forgotUsernameGroup',
        'forgotOtpGroup',
        'forgotResendBtn',
        'forgotChangePhoneBtn',
        'forgotNewPassword',
        'forgotConfirmPassword',
    ]) {
        assert.equal(html.includes(`id="${id}"`), true, `missing #${id} in rendered login page`);
    }

    // Forgot OTP slots use a dedicated class so the 2FA controller (which binds
    // `.otp-digit-input` once at init) never picks these inputs up.
    assert.equal((html.match(/class="forgot-otp-digit"/g) || []).length, 6);
    assert.equal(html.includes('class="otp-slots"'), true);
});
