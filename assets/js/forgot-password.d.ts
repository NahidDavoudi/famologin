export interface ForgotState {
    step: 1 | 2 | 3;
    phone: string;
    username: string;
    resetToken: string | null;
    cooldownUntilMs: number;
}

export interface ForgotValidationResult<TPayload = Record<string, string>> {
    valid: boolean;
    errors: Record<string, string>;
    payload?: TPayload;
    code?: string;
    newPassword?: string;
}

export interface ForgotErrorLike {
    status?: number;
    code?: string;
    message?: string;
    retryAfter?: number | null;
    name?: string;
}

export declare function createForgotState(): ForgotState;
export declare function normalizePhoneInput(raw: unknown): string;
export declare function validateForgotPhone(input: {
    phone?: unknown;
    username?: unknown;
    requireUsername?: boolean;
}): ForgotValidationResult<{ phone: string; username?: string }>;
export declare function validateForgotCode(input: { code?: unknown }): ForgotValidationResult;
export declare function validateForgotNewPassword(input: {
    newPassword?: unknown;
    confirmPassword?: unknown;
}): ForgotValidationResult;
export declare function shouldRevealUsernameField(error: unknown): boolean;
export declare function mapForgotError(error: ForgotErrorLike | null | undefined): string;
export declare function formatCountdown(totalSeconds: unknown): string;

export interface ForgotPasswordDeps {
    transport: {
        forgotPassword(payload: { phone: string; username?: string }): Promise<{ message?: string; expires_in?: number }>;
        verifyResetCode(payload: {
            phone: string;
            code: string;
            username?: string;
        }): Promise<{ reset_token?: string; expires_in?: number }>;
        resetPassword(payload: { token: string; new_password: string }): Promise<{ message?: string }>;
    };
    setMode?: (mode: string, options?: Record<string, unknown>) => void;
    setTitle?: (title?: string, subtitle?: string) => void;
    showGlobalSuccess?: (message: string) => void;
}

export interface ForgotPasswordController {
    begin(): void;
    reset(): void;
}

export declare function initForgotPassword(deps: ForgotPasswordDeps): ForgotPasswordController;
