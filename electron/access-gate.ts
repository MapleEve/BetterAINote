import { randomBytes, timingSafeEqual } from "node:crypto";
import type { IncomingHttpHeaders } from "node:http";

/**
 * The window always loads this origin, whatever port the server got, so that
 * localStorage survives restarts. Only the app's own session proxies it to the
 * local server.
 */
export const APP_HOST = "betterainote.localhost";
export const APP_ORIGIN = `http://${APP_HOST}`;
export const CREDENTIAL_HEADER = "x-betterainote-credential";

export function createCredential() {
    return randomBytes(32).toString("hex");
}

/** Proxied requests carry an absolute URL; Next expects a path. */
export function toRequestPath(url: string | undefined) {
    if (!url) {
        return null;
    }
    if (url.startsWith("/")) {
        return url;
    }
    if (url.startsWith(`${APP_ORIGIN}/`)) {
        return url.slice(APP_ORIGIN.length);
    }
    return null;
}

/**
 * Only the app window knows this launch's credential. Host and Origin are
 * checked as well, so a web page cannot reach the server through DNS
 * rebinding or a cross-site request.
 */
export function isAllowedRequest(
    headers: IncomingHttpHeaders,
    credential: string,
) {
    if (headers.host !== APP_HOST) {
        return false;
    }
    if (headers.origin !== undefined && headers.origin !== APP_ORIGIN) {
        return false;
    }

    const provided = headers[CREDENTIAL_HEADER];
    if (typeof provided !== "string") {
        return false;
    }
    const expectedBytes = Buffer.from(credential);
    const providedBytes = Buffer.from(provided);
    return (
        expectedBytes.length > 0 &&
        expectedBytes.length === providedBytes.length &&
        timingSafeEqual(expectedBytes, providedBytes)
    );
}
