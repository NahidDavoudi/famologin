import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildReturnUrlAllowlist,
  hasPathPrefix,
  normalizeRole,
  resolvePostLoginRedirect,
  resolveRoleHomeUrl,
  validateReturnUrl,
} from '../assets/js/redirect-helpers.js';

test('hasPathPrefix enforces exact segment boundaries rather than naive startsWith', () => {
  assert.equal(hasPathPrefix('/shelf', '/shelf'), true);
  assert.equal(hasPathPrefix('/shelf/', '/shelf'), true);
  assert.equal(hasPathPrefix('/shelf/orders/12', '/shelf'), true);
  assert.equal(hasPathPrefix('/shelf-evil', '/shelf'), false);
  assert.equal(hasPathPrefix('/shelfs', '/shelf'), false);
  assert.equal(hasPathPrefix('/manager/team', ''), true);
});

test('normalizeRole maps new and existing roles accurately', () => {
  assert.equal(normalizeRole('shelf'), 'shelf');
  assert.equal(normalizeRole('teacher'), 'teacher');
  assert.equal(normalizeRole('internal-manager'), 'internal-manager');
  assert.equal(normalizeRole('internal_manager'), 'internal-manager');
  assert.equal(normalizeRole('InternalManager'), 'internal-manager');
  assert.equal(normalizeRole('manager'), 'internal-manager');
  assert.equal(normalizeRole('student'), 'student');
  assert.equal(normalizeRole('admin'), 'admin');
  assert.equal(normalizeRole('supporter'), 'supporter');
  assert.equal(normalizeRole('unknown-role'), '');
});

test('validateReturnUrl allows the 3 new production panel domains and deep links', () => {
  const urls = [
    ['https://shelf.famoacademy.ir/', 'shelf'],
    ['https://shelf.famoacademy.ir/inventory?page=2#top', 'shelf'],
    ['https://manager.famoacademy.ir/', 'manager'],
    ['https://manager.famoacademy.ir/reports/daily', 'manager'],
    ['https://teacher.famoacademy.ir/', 'teacher'],
    ['https://teacher.famoacademy.ir/courses/101', 'teacher'],
  ] as const;

  for (const [url, expectedPanel] of urls) {
    const res = validateReturnUrl(url);
    assert.equal(res.valid, true, `Expected ${url} to be allowlisted`);
    assert.equal(res.panel, expectedPanel);
    assert.equal(res.url, url);
  }
});

test('validateReturnUrl allows staging and development panel URLs only in appropriate modes or explicit env', () => {
  const stagingUrl = 'https://staging-shelf.famoacademy.ir/orders';
  assert.equal(validateReturnUrl(stagingUrl, { appMode: 'production' }).valid, false);
  assert.equal(validateReturnUrl(stagingUrl, { appMode: 'staging' }).valid, true);

  const devUrls = [
    'http://localhost:3000/shelf/items',
    'http://localhost:5174/orders',
    'http://localhost/manager',
    'http://127.0.0.1:3000/teacher/classes',
    'https://shelf.famoacademy.ir/',
  ];
  for (const url of devUrls) {
    assert.equal(
      validateReturnUrl(url, { appMode: 'development' }).valid,
      true,
      `Expected ${url} to be valid in development`,
    );
  }

  // Dev localhost URLs must NOT be accepted in production mode unless explicitly configured
  assert.equal(validateReturnUrl('http://localhost:3000/shelf', { appMode: 'production' }).valid, false);

  // Explicit env URL (e.g., SHELF_URL with custom base path prefix) enforces exact origin + prefix boundary
  const customConfig = { shelfUrl: 'https://staging-shelf.famoacademy.ir/panel' };
  assert.equal(
    validateReturnUrl('https://staging-shelf.famoacademy.ir/panel/items', { clientConfig: customConfig }).valid,
    true,
  );
  assert.equal(
    validateReturnUrl('https://staging-shelf.famoacademy.ir/panel-evil', { clientConfig: customConfig }).valid,
    false,
  );
  assert.equal(
    validateReturnUrl('https://staging-shelf.famoacademy.ir/other', { clientConfig: customConfig }).valid,
    false,
  );
});

test('validateReturnUrl strictly blocks open-redirect tricks, traversal, and substring matches', () => {
  const maliciousUrls = [
    'https://shelf.famoacademy.ir.evil.com/',
    'https://evil-shelf.famoacademy.ir/',
    'https://manager.famoacademy.ir@evil.com/',
    'http://teacher.famoacademy.ir/',
    'https://famoacademy.ir/shelf',
    'https://evil.com/?next=https://shelf.famoacademy.ir/',
    'https://shelf.famoacademy.ir/../admin',
    'https://shelf.famoacademy.ir/%2e%2e/admin',
    '/shelf-evil',
    '/manager_evil',
    '/teacher/../admin',
    '/teacher/%2e%2e/admin',
    '//evil.com/shelf',
    '/\\evil.com',
    'javascript:alert(1)',
    'https://admin.famoacademy.ir/%5cevil',
  ];

  for (const url of maliciousUrls) {
    const res = validateReturnUrl(url, { appMode: 'production' });
    assert.equal(res.valid, false, `Expected malicious/invalid URL to be rejected: ${url}`);
    assert.equal(res.url, '');
  }
});

test('resolvePostLoginRedirect routes shelf, internal-manager, and teacher roles to their exact panels', () => {
  const shelfRes = resolvePostLoginRedirect({
    user: { role: 'shelf' },
    returnUrl: 'https://shelf.famoacademy.ir/orders?tab=pending',
  });
  assert.equal(shelfRes.ok, true);
  assert.equal(shelfRes.usedReturnUrl, true);
  assert.equal(shelfRes.url, 'https://shelf.famoacademy.ir/orders?tab=pending');

  const managerRes = resolvePostLoginRedirect({
    user: { role: 'internal-manager' },
    returnUrl: 'https://manager.famoacademy.ir/staff',
  });
  assert.equal(managerRes.ok, true);
  assert.equal(managerRes.usedReturnUrl, true);
  assert.equal(managerRes.url, 'https://manager.famoacademy.ir/staff');

  const teacherRes = resolvePostLoginRedirect({
    user: { role: 'teacher' },
    returnUrl: 'https://teacher.famoacademy.ir/schedule',
  });
  assert.equal(teacherRes.ok, true);
  assert.equal(teacherRes.usedReturnUrl, true);
  assert.equal(teacherRes.url, 'https://teacher.famoacademy.ir/schedule');

  // Admin can enter any of the new panels via return_url
  const adminToShelf = resolvePostLoginRedirect({
    user: { role: 'admin' },
    returnUrl: 'https://shelf.famoacademy.ir/',
  });
  assert.equal(adminToShelf.ok, true);
  assert.equal(adminToShelf.url, 'https://shelf.famoacademy.ir/');
});

test('resolvePostLoginRedirect falls back to user role panel (NEVER /admin/) when return_url is missing or invalid', () => {
  // Teacher without returnUrl goes to teacher panel, NOT admin
  const teacherNoReturn = resolvePostLoginRedirect({ user: { role: 'teacher' } });
  assert.equal(teacherNoReturn.ok, true);
  assert.equal(teacherNoReturn.url, 'https://teacher.famoacademy.ir/');

  // Teacher with invalid return_url goes to teacher panel, NOT admin
  const teacherInvalidReturn = resolvePostLoginRedirect({
    user: { role: 'teacher' },
    returnUrl: 'https://evil.example/phish',
  });
  assert.equal(teacherInvalidReturn.ok, true);
  assert.equal(teacherInvalidReturn.usedReturnUrl, false);
  assert.equal(teacherInvalidReturn.rejectedReturnUrl, true);
  assert.equal(teacherInvalidReturn.url, 'https://teacher.famoacademy.ir/');

  // Teacher attempting to open admin panel is denied admin and routed to teacher panel
  const teacherCrossPanel = resolvePostLoginRedirect({
    user: { role: 'teacher' },
    returnUrl: 'https://admin.famoacademy.ir/users',
  });
  assert.equal(teacherCrossPanel.ok, true);
  assert.equal(teacherCrossPanel.usedReturnUrl, false);
  assert.equal(teacherCrossPanel.rejectedReturnUrl, true);
  assert.equal(teacherCrossPanel.url, 'https://teacher.famoacademy.ir/');

  // Shelf and internal-manager fall back to their own panels
  assert.equal(
    resolvePostLoginRedirect({ user: { role: 'shelf' }, returnUrl: 'https://shelf.famoacademy.ir.evil.com/' }).url,
    'https://shelf.famoacademy.ir/',
  );
  assert.equal(
    resolvePostLoginRedirect({ user: { role: 'internal_manager' }, returnUrl: 'https://evil.com/' }).url,
    'https://manager.famoacademy.ir/',
  );
  assert.equal(
    resolvePostLoginRedirect({ user: { role: 'student' }, returnUrl: 'https://admin.famoacademy.ir/' }).url,
    'https://dashboard.famoacademy.ir/',
  );

  // Unknown/unsupported role MUST NOT default to /admin/
  const unsupported = resolvePostLoginRedirect({ user: { role: 'guest' }, returnUrl: '' });
  assert.equal(unsupported.ok, false);
  assert.equal(unsupported.url, null);
  assert.equal(unsupported.error, 'UNSUPPORTED_ROLE');
});

test('resolveRoleHomeUrl honors staging and configured client URLs', () => {
  assert.equal(resolveRoleHomeUrl('teacher', {}, 'staging'), 'https://staging-teacher.famoacademy.ir/');
  assert.equal(resolveRoleHomeUrl('shelf', {}, 'development'), '/shelf/');
  assert.equal(
    resolveRoleHomeUrl('internal-manager', { managerUrl: 'https://custom-mgr.famoacademy.ir' }),
    'https://custom-mgr.famoacademy.ir/',
  );
  assert.equal(buildReturnUrlAllowlist({ appMode: 'production' }).some((e) => e.origin === 'https://shelf.famoacademy.ir'), true);
});
