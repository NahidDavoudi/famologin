export interface RedirectClientConfig {
  appMode?: string;
  adminUrl?: string;
  dashboardUrl?: string;
  planUrl?: string;
  shelfUrl?: string;
  managerUrl?: string;
  teacherUrl?: string;
  publicUrl?: string;
  loginUrl?: string;
  allowedReturnUrls?: string | string[];
}

export interface AllowlistEntry {
  panel: string;
  origin: string;
  basePath: string;
}

export interface ReturnUrlValidationResult {
  valid: boolean;
  url: string;
  panel?: string;
  isRelative?: boolean;
  relativeSuffix?: string;
  reason?: string;
}

export interface PostLoginRedirectResult {
  ok: boolean;
  url: string | null;
  panel: string | null;
  usedReturnUrl: boolean;
  rejectedReturnUrl: boolean;
  error: string | null;
}

export const PRODUCTION_PANEL_URLS: Readonly<Record<string, string>>;
export const STAGING_PANEL_URLS: Readonly<Record<string, readonly string[]>>;
export const DEV_PANEL_URLS: Readonly<Record<string, readonly string[]>>;
export const ROLE_DEFAULT_PANEL: Readonly<Record<string, string>>;
export const ROLE_ALLOWED_PANELS: Readonly<Record<string, readonly string[]>>;

export function normalizeRole(rawRole: unknown): string;
export function hasPathPrefix(pathname: string, basePrefix: string): boolean;
export function buildReturnUrlAllowlist(options?: {
  clientConfig?: RedirectClientConfig;
  appMode?: string;
  allowedReturnUrls?: string[];
}): AllowlistEntry[];
export function validateReturnUrl(
  rawReturnUrl: unknown,
  options?: {
    clientConfig?: RedirectClientConfig;
    appMode?: string;
    allowedReturnUrls?: string[];
    source?: unknown;
  },
): ReturnUrlValidationResult;
export function resolveRoleHomeUrl(
  rawRole: unknown,
  clientConfig?: RedirectClientConfig,
  appModeOverride?: string,
): string;
export function resolvePostLoginRedirect(options?: {
  user?: { role?: string } | null;
  returnUrl?: string;
  clientConfig?: RedirectClientConfig;
  appMode?: string;
  source?: unknown;
}): PostLoginRedirectResult;
