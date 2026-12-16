/**
 * Pure allowlist validation and role-based post-login redirect logic.
 * Shared between SSR (`src/renderLoginPage.ts`), client (`assets/js/login.js`),
 * and unit tests (`src/redirectHelpers.test.ts`).
 */

export const PRODUCTION_PANEL_URLS = Object.freeze({
    admin: 'https://admin.famoacademy.ir',
    dashboard: 'https://dashboard.famoacademy.ir',
    plan: 'https://plan.famoacademy.ir',
    shelf: 'https://shelf.famoacademy.ir',
    manager: 'https://manager.famoacademy.ir',
    teacher: 'https://teacher.famoacademy.ir',
});

export const STAGING_PANEL_URLS = Object.freeze({
    admin: [
        'https://staging-admin.famoacademy.ir',
        'https://admin-staging.famoacademy.ir',
        'https://admin.staging.famoacademy.ir',
    ],
    dashboard: [
        'https://staging-dashboard.famoacademy.ir',
        'https://dashboard-staging.famoacademy.ir',
        'https://dashboard.staging.famoacademy.ir',
    ],
    plan: [
        'https://staging-plan.famoacademy.ir',
        'https://plan-staging.famoacademy.ir',
        'https://plan.staging.famoacademy.ir',
    ],
    shelf: [
        'https://staging-shelf.famoacademy.ir',
        'https://shelf-staging.famoacademy.ir',
        'https://shelf.staging.famoacademy.ir',
    ],
    manager: [
        'https://staging-manager.famoacademy.ir',
        'https://manager-staging.famoacademy.ir',
        'https://manager.staging.famoacademy.ir',
    ],
    teacher: [
        'https://staging-teacher.famoacademy.ir',
        'https://teacher-staging.famoacademy.ir',
        'https://teacher.staging.famoacademy.ir',
    ],
});

export const DEV_PANEL_URLS = Object.freeze({
    admin: [
        'http://localhost/famo/v3.10.1/admin',
        'http://localhost/admin',
        'http://127.0.0.1/admin',
        'http://localhost:3000/admin',
        'http://127.0.0.1:3000/admin',
        'http://admin.localhost',
        'http://localhost:5173',
        'http://127.0.0.1:5173',
    ],
    dashboard: [
        'http://localhost/famo/v3.10.1/dashboard',
        'http://localhost/dashboard',
        'http://127.0.0.1/dashboard',
        'http://localhost:3000/dashboard',
        'http://127.0.0.1:3000/dashboard',
        'http://dashboard.localhost',
        'http://localhost:5177',
        'http://127.0.0.1:5177',
    ],
    plan: [
        'http://localhost/famo/v3.10.1/plan',
        'http://localhost/plan',
        'http://127.0.0.1/plan',
        'http://localhost:3000/plan',
        'http://127.0.0.1:3000/plan',
        'http://plan.localhost',
        'http://localhost:5178',
        'http://127.0.0.1:5178',
    ],
    shelf: [
        'http://localhost/famo/v3.10.1/shelf',
        'http://localhost/shelf',
        'http://127.0.0.1/shelf',
        'http://localhost:3000/shelf',
        'http://127.0.0.1:3000/shelf',
        'http://shelf.localhost',
        'http://localhost:3001',
        'http://127.0.0.1:3001',
        'http://localhost:5174',
        'http://127.0.0.1:5174',
    ],
    manager: [
        'http://localhost/famo/v3.10.1/manager',
        'http://localhost/manager',
        'http://127.0.0.1/manager',
        'http://localhost:3000/manager',
        'http://127.0.0.1:3000/manager',
        'http://manager.localhost',
        'http://localhost:3002',
        'http://127.0.0.1:3002',
        'http://localhost:5175',
        'http://127.0.0.1:5175',
    ],
    teacher: [
        'http://localhost/famo/v3.10.1/teacher',
        'http://localhost/teacher',
        'http://127.0.0.1/teacher',
        'http://localhost:3000/teacher',
        'http://127.0.0.1:3000/teacher',
        'http://teacher.localhost',
        'http://localhost:3003',
        'http://127.0.0.1:3003',
        'http://localhost:5176',
        'http://127.0.0.1:5176',
    ],
});

const DEFAULT_RELATIVE_PANEL_PREFIXES = Object.freeze([
    { panel: 'dashboard', prefix: '/dashboard' },
    { panel: 'admin', prefix: '/admin' },
    { panel: 'plan', prefix: '/plan' },
    { panel: 'shelf', prefix: '/shelf' },
    { panel: 'manager', prefix: '/manager' },
    { panel: 'manager', prefix: '/internal-manager' },
    { panel: 'teacher', prefix: '/teacher' },
]);

const ROLE_ALIASES = Object.freeze({
    student: 'student',
    teacher: 'teacher',
    shelf: 'shelf',
    'internal-manager': 'internal-manager',
    internal_manager: 'internal-manager',
    internalmanager: 'internal-manager',
    manager: 'internal-manager',
    admin: 'admin',
    supporter: 'supporter',
});

export const ROLE_DEFAULT_PANEL = Object.freeze({
    student: 'dashboard',
    teacher: 'teacher',
    shelf: 'shelf',
    'internal-manager': 'manager',
    admin: 'admin',
    supporter: 'admin',
});

export const ROLE_ALLOWED_PANELS = Object.freeze({
    student: ['dashboard'],
    teacher: ['teacher'],
    shelf: ['shelf'],
    'internal-manager': ['manager', 'shelf', 'teacher', 'plan'],
    supporter: ['admin', 'plan'],
    admin: ['admin', 'plan', 'shelf', 'manager', 'teacher', 'dashboard'],
});

export function normalizeRole(rawRole) {
    if (typeof rawRole !== 'string') return '';
    const key = rawRole.trim().toLowerCase();
    return ROLE_ALIASES[key] || '';
}

function normalizePathPrefix(pathname) {
    const cleaned = String(pathname || '').replace(/\/+$/, '');
    return cleaned === '' ? '' : cleaned;
}

/**
 * Boundary-aware exact path prefix check:
 * - basePrefix '' (dedicated root origin) matches any path starting with '/'
 * - basePrefix '/shelf' matches '/shelf', '/shelf/', '/shelf/orders',
 *   and REJECTS '/shelf-evil' or '/shelfs'.
 */
export function hasPathPrefix(pathname, basePrefix) {
    const normalizedPath = String(pathname || '/');
    if (basePrefix === '') {
        return normalizedPath.startsWith('/');
    }
    return normalizedPath === basePrefix || normalizedPath.startsWith(`${basePrefix}/`);
}

function hasUnsafeUrlCharsOrTraversal(raw) {
    if (typeof raw !== 'string' || raw === '') return true;
    // Reject ASCII control characters, leading/trailing spaces inside authority, or backslashes
    if (/[\u0000-\u001F\u007F\\]/.test(raw)) return true;
    // Reject encoded backslashes or dot-segment traversal before URL normalization hides them
    const beforeQuery = raw.split(/[?#]/)[0];
    if (/(^|\/)\.\.(\/|$)|%2e%2e|%5c/i.test(beforeQuery)) return true;
    return false;
}

function parseAllowlistEntry(panel, rawUrl) {
    if (typeof rawUrl !== 'string' || rawUrl.trim() === '') return null;
    try {
        const parsed = new URL(rawUrl.trim());
        if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
        if (parsed.username !== '' || parsed.password !== '') return null;
        return {
            panel,
            origin: parsed.origin,
            basePath: normalizePathPrefix(parsed.pathname),
        };
    } catch {
        return null;
    }
}

export function buildReturnUrlAllowlist(options = {}) {
    const clientConfig = options.clientConfig || {};
    const appMode = String(options.appMode || clientConfig.appMode || 'production')
        .trim()
        .toLowerCase();
    const isDev = appMode === 'development' || appMode === 'dev' || appMode === 'local';
    const isStaging = appMode === 'staging';

    const entries = [];
    const seen = new Set();

    const add = (panel, rawUrl) => {
        const entry = parseAllowlistEntry(panel, rawUrl);
        if (!entry) return;
        const key = `${entry.panel}|${entry.origin}|${entry.basePath}`;
        if (seen.has(key)) return;
        seen.add(key);
        entries.push(entry);
    };

    // 1. Explicit configured panel URLs from environment (.env)
    const configPanelMap = [
        ['admin', clientConfig.adminUrl],
        ['dashboard', clientConfig.dashboardUrl],
        ['plan', clientConfig.planUrl],
        ['shelf', clientConfig.shelfUrl],
        ['manager', clientConfig.managerUrl],
        ['teacher', clientConfig.teacherUrl],
    ];
    for (const [panel, url] of configPanelMap) {
        if (url) add(panel, url);
    }

    // Extra comma/whitespace-separated custom origins/prefixes if configured in env
    const extraList = Array.isArray(options.allowedReturnUrls)
        ? options.allowedReturnUrls
        : Array.isArray(clientConfig.allowedReturnUrls)
            ? clientConfig.allowedReturnUrls
            : typeof clientConfig.allowedReturnUrls === 'string'
                ? clientConfig.allowedReturnUrls.split(',')
                : [];
    for (const item of extraList) {
        if (item && item.trim()) add('custom', item.trim());
    }

    // 2. Canonical Production panel URLs (always allowlisted)
    for (const [panel, url] of Object.entries(PRODUCTION_PANEL_URLS)) {
        add(panel, url);
    }

    // 3. Staging URLs (enabled in staging and development modes)
    if (isStaging || isDev) {
        for (const [panel, urls] of Object.entries(STAGING_PANEL_URLS)) {
            for (const url of urls) {
                add(panel, url);
            }
        }
    }

    // 4. Local development URLs (enabled strictly in development modes)
    if (isDev) {
        for (const [panel, urls] of Object.entries(DEV_PANEL_URLS)) {
            for (const url of urls) {
                add(panel, url);
            }
        }
    }

    // More specific (longer) basePaths checked first
    entries.sort((a, b) => b.basePath.length - a.basePath.length);
    return entries;
}

/**
 * Validates a return_url strictly using exact origin + boundary-aware path prefix matching.
 * Never uses naive substring `contains` or unbounded `startsWith`.
 */
export function validateReturnUrl(rawReturnUrl, options = {}) {
    if (options.source === 'telegram') {
        return { valid: false, url: '', reason: 'telegram_source' };
    }
    if (typeof rawReturnUrl !== 'string') {
        return { valid: false, url: '', reason: 'empty' };
    }

    const candidate = rawReturnUrl.trim();
    if (candidate === '' || hasUnsafeUrlCharsOrTraversal(candidate)) {
        return { valid: false, url: '', reason: 'unsafe_or_empty' };
    }

    // Same-origin relative path (must start with a single '/' and never '//')
    if (candidate.startsWith('/')) {
        if (candidate.startsWith('//')) {
            return { valid: false, url: '', reason: 'protocol_relative' };
        }
        try {
            const parsed = new URL(candidate, 'http://localhost');
            if (parsed.origin !== 'http://localhost') {
                return { valid: false, url: '', reason: 'origin_mismatch' };
            }

            const matchedPrefix = DEFAULT_RELATIVE_PANEL_PREFIXES.find(({ prefix }) =>
                hasPathPrefix(parsed.pathname, prefix),
            );
            if (!matchedPrefix) {
                return { valid: false, url: '', reason: 'unknown_relative_panel' };
            }

            const restPath = parsed.pathname.slice(matchedPrefix.prefix.length).replace(/^\/+/, '');
            const relativeSuffix = [restPath, parsed.search, parsed.hash].filter(Boolean).join('');

            return {
                valid: true,
                url: candidate,
                panel: matchedPrefix.panel,
                isRelative: true,
                relativeSuffix,
            };
        } catch {
            return { valid: false, url: '', reason: 'parse_error' };
        }
    }

    // Absolute URL: validate against exact allowlisted origin + boundary-matched path prefix
    let parsed;
    try {
        parsed = new URL(candidate);
    } catch {
        return { valid: false, url: '', reason: 'parse_error' };
    }

    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
        return { valid: false, url: '', reason: 'disallowed_protocol' };
    }
    if (parsed.username !== '' || parsed.password !== '') {
        return { valid: false, url: '', reason: 'credentials_in_url' };
    }

    const allowlist = buildReturnUrlAllowlist(options);
    const matched = allowlist.find(
        (entry) => parsed.origin === entry.origin && hasPathPrefix(parsed.pathname, entry.basePath),
    );

    if (!matched) {
        return { valid: false, url: '', reason: 'not_allowlisted' };
    }

    return {
        valid: true,
        url: parsed.href,
        panel: matched.panel,
        isRelative: false,
        relativeSuffix: '',
    };
}

function ensureTrailingSlash(url) {
    if (!url) return '';
    return url.endsWith('/') ? url : `${url}/`;
}

export function resolveRoleHomeUrl(rawRole, clientConfig = {}, appModeOverride) {
    const role = normalizeRole(rawRole);
    const panel = ROLE_DEFAULT_PANEL[role];
    if (!panel) return '';

    const appMode = String(appModeOverride || clientConfig.appMode || 'production')
        .trim()
        .toLowerCase();
    const isDev = appMode === 'development' || appMode === 'dev' || appMode === 'local';
    const isStaging = appMode === 'staging';

    const configMap = {
        admin: clientConfig.adminUrl,
        dashboard: clientConfig.dashboardUrl,
        plan: clientConfig.planUrl,
        shelf: clientConfig.shelfUrl,
        manager: clientConfig.managerUrl,
        teacher: clientConfig.teacherUrl,
    };

    const configured = configMap[panel];
    if (configured) {
        return ensureTrailingSlash(configured);
    }

    if (isDev) {
        return `/${panel}/`;
    }

    if (isStaging && STAGING_PANEL_URLS[panel] && STAGING_PANEL_URLS[panel][0]) {
        return ensureTrailingSlash(STAGING_PANEL_URLS[panel][0]);
    }

    const prodBase = PRODUCTION_PANEL_URLS[panel];
    return prodBase ? ensureTrailingSlash(prodBase) : '';
}

/**
 * Resolves the post-login destination URL cleanly:
 * - Validates return_url strictly against the allowlist + the user's role permissions.
 * - Preserves valid allowlisted return_urls (e.g. shelf, manager, teacher).
 * - If return_url is missing, invalid, or forbidden for the role, falls back to the
 *   user's OWN role home (never defaulting non-admin roles to /admin/).
 * - If the user's role is unrecognized/unsupported, returns ok: false with no redirect URL.
 */
export function resolvePostLoginRedirect({
    user,
    returnUrl = '',
    clientConfig = {},
    appMode,
    source = '',
} = {}) {
    const role = normalizeRole(user && user.role);
    const defaultPanel = ROLE_DEFAULT_PANEL[role] || '';
    const allowedPanels = ROLE_ALLOWED_PANELS[role] || [];
    const roleHome = resolveRoleHomeUrl(role, clientConfig, appMode);

    const hasExplicitReturn = typeof returnUrl === 'string' && returnUrl.trim() !== '';
    const validated = hasExplicitReturn
        ? validateReturnUrl(returnUrl, { clientConfig, appMode, source })
        : { valid: false, url: '', panel: '', isRelative: false, relativeSuffix: '' };

    if (!defaultPanel || !roleHome) {
        return {
            ok: false,
            url: null,
            panel: null,
            usedReturnUrl: false,
            rejectedReturnUrl: hasExplicitReturn && !validated.valid,
            error: 'UNSUPPORTED_ROLE',
        };
    }

    if (validated.valid) {
        const panelPermitted =
            validated.panel === 'custom'
                ? role === 'admin' || role === 'internal-manager'
                : allowedPanels.includes(validated.panel);

        if (panelPermitted) {
            if (validated.isRelative) {
                const targetHome = resolvePanelHomeByKey(validated.panel, clientConfig, appMode);
                const resolvedRelative = targetHome
                    ? `${targetHome.replace(/\/+$/, '')}/${validated.relativeSuffix}`
                    : validated.url;
                return {
                    ok: true,
                    url: resolvedRelative,
                    panel: validated.panel,
                    usedReturnUrl: true,
                    rejectedReturnUrl: false,
                    error: null,
                };
            }

            return {
                ok: true,
                url: validated.url,
                panel: validated.panel,
                usedReturnUrl: true,
                rejectedReturnUrl: false,
                error: null,
            };
        }
    }

    return {
        ok: true,
        url: roleHome,
        panel: defaultPanel,
        usedReturnUrl: false,
        rejectedReturnUrl: hasExplicitReturn,
        error: null,
    };
}

function resolvePanelHomeByKey(panel, clientConfig = {}, appModeOverride) {
    const appMode = String(appModeOverride || clientConfig.appMode || 'production')
        .trim()
        .toLowerCase();
    const isDev = appMode === 'development' || appMode === 'dev' || appMode === 'local';
    const isStaging = appMode === 'staging';

    const configMap = {
        admin: clientConfig.adminUrl,
        dashboard: clientConfig.dashboardUrl,
        plan: clientConfig.planUrl,
        shelf: clientConfig.shelfUrl,
        manager: clientConfig.managerUrl,
        teacher: clientConfig.teacherUrl,
    };
    if (configMap[panel]) return ensureTrailingSlash(configMap[panel]);
    if (isDev) return `/${panel}/`;
    if (isStaging && STAGING_PANEL_URLS[panel] && STAGING_PANEL_URLS[panel][0]) {
        return ensureTrailingSlash(STAGING_PANEL_URLS[panel][0]);
    }
    return PRODUCTION_PANEL_URLS[panel] ? ensureTrailingSlash(PRODUCTION_PANEL_URLS[panel]) : '';
}
