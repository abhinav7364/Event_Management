const REFRESH_COOKIE_NAME = 'refreshToken';
const REFRESH_TOKEN_TTL_MS = 7 * 24 * 60 * 60 * 1000;

/**
 * Returns centralized HttpOnly cookie options for setting the refresh token.
 * In production, defaults to SameSite=None; Secure for cross-site frontend/backend deployments.
 */
const getRefreshCookieOptions = () => {
    const isProduction = process.env.NODE_ENV === 'production';
    const requestedSameSite = (
        process.env.COOKIE_SAMESITE || (isProduction ? 'none' : 'lax')
    ).toLowerCase();

    const sameSite = ['lax', 'strict', 'none'].includes(requestedSameSite)
        ? requestedSameSite
        : (isProduction ? 'none' : 'lax');

    const secure = process.env.COOKIE_SECURE !== undefined
        ? process.env.COOKIE_SECURE === 'true'
        : (isProduction || sameSite === 'none');

    return {
        httpOnly: true,
        secure,
        sameSite,
        path: '/api/auth',
        maxAge: REFRESH_TOKEN_TTL_MS
    };
};

/**
 * Returns matching cookie options (without maxAge) for clearing the refresh token cookie.
 */
const getClearRefreshCookieOptions = () => {
    const { maxAge: _maxAge, ...clearOptions } = getRefreshCookieOptions();
    return clearOptions;
};

module.exports = {
    REFRESH_COOKIE_NAME,
    REFRESH_TOKEN_TTL_MS,
    getRefreshCookieOptions,
    getClearRefreshCookieOptions
};
