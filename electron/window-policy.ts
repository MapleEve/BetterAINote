import { APP_ORIGIN } from "./access-gate";

function parseUrl(value: string) {
    try {
        return new URL(value);
    } catch {
        return null;
    }
}

export function isAppUrl(value: string) {
    return parseUrl(value)?.origin === APP_ORIGIN;
}

/** Links the system browser may open. Other schemes could start programs. */
export function isExternalWebUrl(value: string) {
    const url = parseUrl(value);
    return (
        url !== null &&
        (url.protocol === "https:" || url.protocol === "http:") &&
        url.origin !== APP_ORIGIN
    );
}

/** Copying a transcript is the only permission the interface needs. */
export function isAllowedPermission(permission: string, requestingUrl: string) {
    return (
        permission === "clipboard-sanitized-write" && isAppUrl(requestingUrl)
    );
}

export function isOnboardingUrl(value: string) {
    return isAppUrl(value) && parseUrl(value)?.pathname === "/onboarding";
}
