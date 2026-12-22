import { type IncomingHttpHeaders, request } from "node:http";
import { connect } from "node:net";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
    APP_HOST,
    APP_ORIGIN,
    CREDENTIAL_HEADER,
    createCredential,
} from "../../electron/access-gate";
import {
    createRequestServer,
    type RequestHandler,
} from "../../electron/request-server";
import {
    isAllowedPermission,
    isAppUrl,
    isExternalWebUrl,
    isOnboardingUrl,
} from "../../electron/window-policy";

describe("desktop local server", () => {
    const credential = createCredential();
    const allowed = { host: APP_HOST, [CREDENTIAL_HEADER]: credential };
    let gate: ReturnType<typeof createRequestServer>;
    let port: number;
    const handler = vi.fn<RequestHandler>();

    beforeEach(async () => {
        handler.mockReset();
        handler.mockImplementation(async (_request, response) => {
            response.end("ok");
        });
        gate = createRequestServer(credential);
        gate.setHandler(handler);
        port = await gate.listen();
    });

    afterEach(() => gate.drain(0));

    function send(headers: IncomingHttpHeaders, path = "/api/health") {
        return new Promise<number | undefined>((resolve, reject) => {
            request({ host: "127.0.0.1", port, path, headers }, (response) => {
                response.resume();
                response.on("end", () => resolve(response.statusCode));
            })
                .on("error", reject)
                .end();
        });
    }

    it("serves the app window and hides the credential from Next", async () => {
        await expect(send(allowed)).resolves.toBe(200);
        await expect(
            send({ ...allowed, origin: APP_ORIGIN }, `${APP_ORIGIN}/a?b=1`),
        ).resolves.toBe(200);

        expect(handler.mock.calls[1][0].url).toBe("/a?b=1");
        expect(handler.mock.calls[1][0].headers).not.toHaveProperty(
            CREDENTIAL_HEADER,
        );
    });

    it("rejects other programs and web pages, static files included", async () => {
        const rejected: Array<[IncomingHttpHeaders, string?]> = [
            [{}],
            [{ host: APP_HOST }],
            [{ ...allowed, host: `127.0.0.1:${port}` }],
            [{ ...allowed, host: `${APP_HOST}.example.test` }],
            [{ ...allowed, origin: "https://example.test" }],
            [{ ...allowed, origin: "null" }],
            [{ ...allowed, [CREDENTIAL_HEADER]: createCredential() }],
            [{ ...allowed, [CREDENTIAL_HEADER]: credential.slice(1) }],
            [{ ...allowed, [CREDENTIAL_HEADER]: "" }],
            [{ host: APP_HOST }, "/_next/static/chunk.js"],
            [allowed, "http://example.test/api/health"],
        ];
        for (const [headers, path] of rejected) {
            await expect(send(headers, path)).resolves.toBe(403);
        }
        expect(handler).not.toHaveBeenCalled();
    });

    it("only listens on the loopback address", () => {
        expect(gate.server.address()).toMatchObject({ address: "127.0.0.1" });
    });

    it("has no sign-in routes", async () => {
        for (const path of [
            "/api/auth/sign-in/anonymous",
            "/api/auth",
            "/API/auth/get-session",
        ]) {
            await expect(send(allowed, path)).resolves.toBe(404);
        }
        expect(handler).not.toHaveBeenCalled();
    });

    it("drops protocol upgrades", async () => {
        const closed = new Promise<void>((resolve, reject) => {
            const socket = connect(port, "127.0.0.1", () => {
                socket.write(
                    `GET / HTTP/1.1\r\nHost: ${APP_HOST}\r\n${CREDENTIAL_HEADER}: ${credential}\r\nConnection: Upgrade\r\nUpgrade: websocket\r\n\r\n`,
                );
            });
            socket.on("data", () => reject(new Error("The server answered")));
            socket.on("close", () => resolve());
            socket.on("error", () => resolve());
        });
        await closed;
        expect(handler).not.toHaveBeenCalled();
    });

    it("lets a request in progress finish while stopping", async () => {
        let finish = () => {};
        handler.mockImplementationOnce(async (_request, response) => {
            await new Promise<void>((resolve) => {
                finish = resolve;
            });
            response.end("ok");
        });
        const pending = send(allowed);
        await vi.waitFor(() => expect(handler).toHaveBeenCalledOnce());

        const drained = gate.drain(5_000);
        finish();

        await expect(pending).resolves.toBe(200);
        await drained;
        await expect(send(allowed)).rejects.toThrow();
    });
});

describe("desktop window policy", () => {
    it("keeps only the app's own origin in the window", () => {
        expect(isAppUrl(`${APP_ORIGIN}/dashboard`)).toBe(true);
        for (const url of [
            "http://127.0.0.1/",
            `${APP_ORIGIN}.example.test/`,
            `https://${APP_HOST}/`,
            `http://user@${APP_HOST}:81/`,
            "file:///etc/hosts",
            "not a url",
        ]) {
            expect(isAppUrl(url)).toBe(false);
        }
    });

    it("opens only web links outside the app", () => {
        expect(isExternalWebUrl("https://example.test/a")).toBe(true);
        for (const url of [
            "file:///Applications/Calculator.app",
            "javascript:alert(1)",
            "ssh://example.test",
            `${APP_ORIGIN}/dashboard`,
            "",
        ]) {
            expect(isExternalWebUrl(url)).toBe(false);
        }
    });

    it("grants only clipboard writes, and only to the app", () => {
        const permission = "clipboard-sanitized-write";
        expect(isAllowedPermission(permission, `${APP_ORIGIN}/`)).toBe(true);
        expect(isAllowedPermission(permission, "https://example.test")).toBe(
            false,
        );
        for (const other of ["media", "clipboard-read", "geolocation"]) {
            expect(isAllowedPermission(other, `${APP_ORIGIN}/`)).toBe(false);
        }
    });

    it("recognizes the onboarding page", () => {
        expect(isOnboardingUrl(`${APP_ORIGIN}/onboarding?step=2`)).toBe(true);
        expect(isOnboardingUrl(`${APP_ORIGIN}/dashboard`)).toBe(false);
        expect(isOnboardingUrl("https://example.test/onboarding")).toBe(false);
    });
});
