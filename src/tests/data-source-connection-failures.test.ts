import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { SourceProvider } from "@/lib/data-sources/catalog";
import { DATA_SOURCE_CATALOG } from "@/lib/data-sources/catalog";
import { getSourceProviderDefinition } from "@/lib/data-sources/providers";
import {
    getConnectionFailureCode,
    isSourceSignInRejected,
} from "@/lib/data-sources/providers/upstream-error";
import type { ResolvedSourceConnection } from "@/lib/data-sources/types";

const SECRETS = {
    bearerToken: "fake",
    deviceCredential: "fake",
    sessionId: "fake",
    userAccessToken: "fake",
};

let baseUrl = "";
let status = 401;
const server = createServer((_request, response) => {
    response.writeHead(status, { "Content-Type": "application/json" });
    response.end("{}");
});

beforeAll(async () => {
    await new Promise<void>((resolve) =>
        server.listen(0, "127.0.0.1", resolve),
    );
    baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(async () => {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
});

function createClient(provider: SourceProvider) {
    const connection: ResolvedSourceConnection = {
        authMode: DATA_SOURCE_CATALOG[provider].authModes[0],
        baseUrl,
        config: {},
        enabled: true,
        lastSync: null,
        provider,
        secrets: SECRETS,
        userId: "user-1",
    };
    return getSourceProviderDefinition(provider).createClient(connection);
}

describe("data source connection failures", () => {
    it.each([
        "plaud",
        "ticnote",
        "feishu-minutes",
        "dingtalk-a1",
        "iflyrec",
    ] as const)("tells a refused %s sign-in from a bad reply", async (provider) => {
        status = 401;
        const refused = createClient(provider);
        await expect(refused.testConnection()).resolves.toBe(false);
        expect(
            getConnectionFailureCode(refused.getLastConnectionFailure?.()),
        ).toBe("connection-rejected");
        await expect(refused.listRecordings()).rejects.toSatisfy(
            isSourceSignInRejected,
        );

        status = 200;
        const unexpected = createClient(provider);
        await expect(unexpected.testConnection()).resolves.toBe(false);
        expect(
            getConnectionFailureCode(unexpected.getLastConnectionFailure?.()),
        ).toBe("invalid-connection");
    });

    it("treats outages and network errors as unreachable", async () => {
        status = 503;
        const down = createClient("iflyrec");
        await down.testConnection();
        expect(
            getConnectionFailureCode(down.getLastConnectionFailure?.()),
        ).toBe("connection-unreachable");
        await expect(down.listRecordings()).rejects.not.toSatisfy(
            isSourceSignInRejected,
        );
        expect(getConnectionFailureCode(new TypeError("fetch failed"))).toBe(
            "connection-unreachable",
        );
        expect(getConnectionFailureCode(null)).toBe("invalid-connection");
    });
});
