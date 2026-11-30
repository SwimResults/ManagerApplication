/** Payload of a JWT, or {} if the token can't be decoded. The signature is not checked (the backend does that). */
export function decodeJwtPayload(token: string | null | undefined): Record<string, unknown> {
    const part = token?.split('.')[1];
    if (!part) return {};
    try {
        const base64 = part.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(part.length / 4) * 4, '=');
        const json = decodeURIComponent(Array.from(atob(base64), c => '%' + c.charCodeAt(0).toString(16).padStart(2, '0')).join(''));
        const payload = JSON.parse(json);
        return payload && typeof payload === 'object' ? payload : {};
    } catch {
        return {};
    }
}

/** Keycloak realm roles (`realm_access.roles`) of an access token. */
export function realmRoles(accessToken: string | null | undefined): string[] {
    const access = decodeJwtPayload(accessToken)['realm_access'] as {roles?: unknown} | undefined;
    return Array.isArray(access?.roles) ? access.roles.filter((r): r is string => typeof r === 'string') : [];
}

/** Managers and admins may manage meetings (admins all of them). */
export function canManageMeetings(roles: string[]): boolean {
    return roles.includes('manager') || roles.includes('admin');
}
