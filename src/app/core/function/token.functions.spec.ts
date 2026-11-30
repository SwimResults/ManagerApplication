import {canManageMeetings, decodeJwtPayload, realmRoles} from './token.functions';

function token(payload: object): string {
    const base64url = btoa(unescape(encodeURIComponent(JSON.stringify(payload)))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    return 'eyJhbGciOiJSUzI1NiJ9.' + base64url + '.signature';
}

describe('token functions', () => {
    it('decodes base64url payloads with non-ASCII text', () => {
        expect(decodeJwtPayload(token({given_name: 'Konrad Weiß', events: ['BGF26']}))).toEqual({given_name: 'Konrad Weiß', events: ['BGF26']});
    });

    it('returns {} for missing or broken tokens', () => {
        expect(decodeJwtPayload(undefined)).toEqual({});
        expect(decodeJwtPayload('')).toEqual({});
        expect(decodeJwtPayload('a.%%%.c')).toEqual({});
    });

    it('reads the realm roles', () => {
        expect(realmRoles(token({realm_access: {roles: ['manager', 'private', 7]}}))).toEqual(['manager', 'private']);
        expect(realmRoles(token({}))).toEqual([]);
        expect(realmRoles(null)).toEqual([]);
    });

    it('lets managers and admins manage meetings', () => {
        expect(canManageMeetings(['manager'])).toBeTrue();
        expect(canManageMeetings(['admin'])).toBeTrue();
        expect(canManageMeetings(['private', 'speaker'])).toBeFalse();
    });
});
