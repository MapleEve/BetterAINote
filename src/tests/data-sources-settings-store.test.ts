import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
    getMissingSourceFields,
    getSourceActionMessage,
    getSourceStatus,
} from "@/features/data-sources/data-source-status";
import { createDataSourcesSettingsStore } from "@/features/data-sources/data-sources-settings-store";
import {
    DATA_SOURCE_CATALOG,
    getSourceCapabilitiesForAuthMode,
    type SourceProvider,
} from "@/lib/data-sources/catalog";
import {
    type DataSourceDisplayState,
    getProviderFormFields,
} from "@/lib/data-sources/presentation";

function makeSource(
    provider: SourceProvider,
    overrides: Partial<DataSourceDisplayState> = {},
): DataSourceDisplayState {
    const catalog = DATA_SOURCE_CATALOG[provider];
    return {
        authMode: catalog.authModes[0],
        authModes: catalog.authModes,
        baseUrl: catalog.defaultBaseUrl,
        capabilities: catalog.capabilities,
        config: {},
        connected: false,
        connectionStatus: "ready",
        displayName: catalog.displayName,
        enabled: false,
        lastSync: null,
        lastSyncError: null,
        lastSyncFinishedAt: null,
        lastSyncStartedAt: null,
        provider,
        recordingCount: 0,
        runtimeStatus: "active",
        secretsConfigured: {},
        syncStatus: "idle",
        ...overrides,
    };
}

type Reply = Response | Promise<Response>;

/** Answers requests by path; GET /api/data-sources returns `server.sources`. */
function stubServer(replies: Record<string, () => Reply> = {}) {
    const server = {
        requests: [] as Array<{ body: unknown; key: string }>,
        sources: [makeSource("plaud"), makeSource("iflyrec")],
    };
    vi.stubGlobal(
        "fetch",
        vi.fn(async (url: string, init: RequestInit = {}) => {
            const key = `${init.method ?? "GET"} ${url}`;
            server.requests.push({
                body: init.body ? JSON.parse(String(init.body)) : null,
                key,
            });
            if (replies[key]) return replies[key]();
            if (key === "GET /api/data-sources") {
                return Response.json({ sources: server.sources });
            }
            return Response.json({ success: true });
        }),
    );
    return server;
}

function deferred<T>() {
    let resolve!: (value: T) => void;
    const promise = new Promise<T>((done) => {
        resolve = done;
    });
    return { promise, resolve };
}

function secretField(provider: SourceProvider) {
    const field = getProviderFormFields(
        makeSource(provider),
        {},
        "zh-CN",
        "settings",
    ).find((candidate) => candidate.target === "secret");
    if (!field) throw new Error(`No secret field for ${provider}`);
    return field;
}

const LOCKED = () =>
    Response.json(
        { code: "database-locked", error: "Failed to save data sources" },
        { status: 500 },
    );

describe("data sources settings store", () => {
    beforeEach(() => {
        vi.useFakeTimers();
        vi.spyOn(console, "error").mockImplementation(() => {});
    });

    afterEach(() => {
        vi.useRealTimers();
        vi.restoreAllMocks();
        vi.unstubAllGlobals();
    });

    it("keeps a locked save's draft and sends the same draft on retry", async () => {
        let locked = true;
        const server = stubServer({
            "PUT /api/data-sources": () =>
                locked ? LOCKED() : Response.json({ success: true }),
        });
        const store = createDataSourcesSettingsStore();
        await store.refreshSources();
        const plaud = makeSource("plaud");
        store.updateField(plaud, secretField("plaud"), "fake-draft");
        store.updateSource("plaud", (source) => ({ ...source, enabled: true }));
        const draft = { ...plaud, ...store.getState().edits.plaud };

        await expect(store.saveSourceSettings(draft)).resolves.toBe(false);
        expect(store.getState().actions.plaud).toEqual({
            errorCode: "database-locked",
            kind: "save",
            phase: "error",
        });
        expect(store.getState().secretDrafts.plaud).toEqual({
            bearerToken: "fake-draft",
        });
        expect(store.getState().edits.plaud?.enabled).toBe(true);

        locked = false;
        await expect(store.saveSourceSettings(draft)).resolves.toBe(true);
        const saves = server.requests.filter((request) =>
            request.key.startsWith("PUT"),
        );
        expect(saves).toHaveLength(2);
        expect(saves[1]?.body).toEqual(saves[0]?.body);
        expect(saves[1]?.body).toMatchObject({
            enabled: true,
            secrets: { bearerToken: "fake-draft" },
        });
        expect(store.getState().secretDrafts.plaud).toBeUndefined();
        expect(store.getState().edits.plaud).toBeUndefined();
    });

    it("saves one provider without dropping another provider's draft", async () => {
        stubServer();
        const store = createDataSourcesSettingsStore();
        await store.refreshSources();
        store.updateField(
            makeSource("iflyrec"),
            secretField("iflyrec"),
            "fake-session",
        );
        store.updateSource("iflyrec", (source) => ({
            ...source,
            baseUrl: "https://draft.example.test",
        }));

        await store.saveSourceSettings(makeSource("plaud"));

        expect(store.getState().secretDrafts.iflyrec).toEqual({
            sessionId: "fake-session",
        });
        expect(store.getState().edits.iflyrec?.baseUrl).toBe(
            "https://draft.example.test",
        );
    });

    it("files overlapping results under the provider that asked", async () => {
        const plaudTest = deferred<Response>();
        stubServer({ "POST /api/data-sources/test": () => plaudTest.promise });
        const store = createDataSourcesSettingsStore();
        await store.refreshSources();

        const pendingTest = store.testSourceSettings(makeSource("plaud"));
        await store.saveSourceSettings(makeSource("iflyrec"));
        expect(store.getState().actions).toEqual({
            iflyrec: { kind: "save", phase: "done" },
            plaud: { kind: "test", phase: "busy" },
        });

        plaudTest.resolve(
            Response.json(
                { code: "connection-rejected", error: "x" },
                { status: 400 },
            ),
        );
        await pendingTest;
        expect(store.getState().actions).toEqual({
            iflyrec: { kind: "save", phase: "done" },
            plaud: {
                errorCode: "connection-rejected",
                kind: "test",
                phase: "error",
            },
        });
    });

    it("clears a success on time but never a newer action in the slot", async () => {
        const secondTest = deferred<Response>();
        let tests = 0;
        stubServer({
            "POST /api/data-sources/test": () => {
                tests += 1;
                return tests === 1
                    ? Response.json({ success: true })
                    : secondTest.promise;
            },
        });
        const store = createDataSourcesSettingsStore();
        await store.testSourceSettings(makeSource("plaud"));
        void store.testSourceSettings(makeSource("plaud"));

        await vi.advanceTimersByTimeAsync(5000);
        expect(store.getState().actions.plaud).toEqual({
            kind: "test",
            phase: "busy",
        });

        secondTest.resolve(Response.json({ success: true }));
        await vi.advanceTimersByTimeAsync(0);
        expect(store.getState().actions.plaud?.phase).toBe("done");
        await vi.advanceTimersByTimeAsync(5000);
        expect(store.getState().actions.plaud).toBeUndefined();
    });

    it("keeps a failure until that provider's form changes", async () => {
        stubServer({ "POST /api/data-sources/reconnect": LOCKED });
        const store = createDataSourcesSettingsStore();
        await store.refreshSources();
        await store.reconnectSourceSettings(makeSource("plaud"));
        await vi.advanceTimersByTimeAsync(60_000);
        store.updateSource("iflyrec", (source) => source);
        expect(store.getState().actions.plaud?.phase).toBe("error");

        store.updateField(makeSource("plaud"), secretField("plaud"), "x");
        expect(store.getState().actions.plaud).toBeUndefined();

        store.rejectAction("plaud", "test");
        expect(store.getState().actions.plaud?.errorCode).toBe(
            "missing-fields",
        );
    });

    it("ignores a list response older than the one already shown", async () => {
        const slow = deferred<Response>();
        let reads = 0;
        stubServer({
            "GET /api/data-sources": () => {
                reads += 1;
                return reads === 1
                    ? slow.promise
                    : Response.json({
                          sources: [makeSource("plaud", { enabled: true })],
                      });
            },
        });
        const store = createDataSourcesSettingsStore();
        const stale = store.loadSources();
        await store.refreshSources();
        slow.resolve(Response.json({ sources: [makeSource("plaud")] }));
        await stale;

        expect(store.getState().savedSources[0]?.enabled).toBe(true);
    });

    it("drops a saved draft once a later load brings the stored values", async () => {
        let down = false;
        const server = stubServer({
            "GET /api/data-sources": () =>
                down
                    ? Response.json({ error: "x" }, { status: 500 })
                    : Response.json({ sources: server.sources }),
        });
        const store = createDataSourcesSettingsStore();
        await store.refreshSources();
        store.updateSource("plaud", (source) => ({ ...source, enabled: true }));
        down = true;
        await store.disconnectSourceSettings(makeSource("plaud"));
        expect(store.getState().edits.plaud?.enabled).toBe(true);

        down = false;
        await store.refreshSources();
        expect(store.getState().edits.plaud).toBeUndefined();
    });

    it("keeps what was typed after a save whose read-back failed", async () => {
        let down = false;
        const server = stubServer({
            "GET /api/data-sources": () =>
                down
                    ? Response.json({ error: "x" }, { status: 500 })
                    : Response.json({ sources: server.sources }),
        });
        const store = createDataSourcesSettingsStore();
        await store.refreshSources();
        down = true;
        await store.saveSourceSettings(makeSource("plaud"));
        store.updateSource("plaud", (source) => ({
            ...source,
            config: { server: "custom", customApiBase: "https://typed.test" },
        }));

        down = false;
        await store.loadSources();
        await store.loadSources();
        expect(store.getState().edits.plaud?.config).toEqual({
            customApiBase: "https://typed.test",
            server: "custom",
        });
    });

    it("reports a failed load and recovers on retry", async () => {
        let down = true;
        const server = stubServer({
            "GET /api/data-sources": () =>
                down
                    ? Response.json({ error: "x" }, { status: 500 })
                    : Response.json({ sources: server.sources }),
        });
        const store = createDataSourcesSettingsStore();
        const listener = vi.fn();
        const unsubscribe = store.subscribe(listener);
        await store.refreshSources();
        expect(store.getState()).toMatchObject({
            isLoading: false,
            loadFailed: true,
        });

        down = false;
        await store.refreshSources();
        expect(store.getState().loadFailed).toBe(false);
        expect(store.getState().savedSources).toHaveLength(2);
        unsubscribe();
        listener.mockClear();
        await store.disconnectSourceSettings(makeSource("plaud"));
        expect(listener).not.toHaveBeenCalled();
    });

    it("blames a sync only on the source that was not read", async () => {
        const server = stubServer({
            "POST /api/data-sources/sync": () =>
                Response.json({ error: "x", success: false }),
        });
        const store = createDataSourcesSettingsStore();
        await store.refreshSources();
        await store.syncSource(makeSource("plaud"));
        expect(store.getState().actions.plaud).toMatchObject({
            kind: "sync",
            phase: "error",
        });

        server.sources = [
            makeSource("plaud", {
                lastSyncFinishedAt: "2026-12-22T10:00:00.000Z",
            }),
        ];
        await store.syncSource(makeSource("plaud"));
        expect(store.getState().actions.plaud).toBeUndefined();
    });
});

describe("data source status", () => {
    const connected = {
        connected: true,
        enabled: true,
        recordingCount: 2,
        secretsConfigured: { bearerToken: true },
    };

    it.each([
        ["connected", {}],
        ["connected-empty", { recordingCount: 0 }],
        ["syncing", { syncStatus: "syncing" }],
        ["error", { syncStatus: "error" }],
        [
            "permission",
            { lastSyncError: "permission-denied", syncStatus: "error" },
        ],
        ["expired", { connectionStatus: "expired", syncStatus: "error" }],
        ["paused", { connected: false, enabled: false, syncStatus: "error" }],
        ["planned", { runtimeStatus: "planned" }],
        [
            "needs-setup",
            { connected: false, enabled: false, secretsConfigured: {} },
        ],
        [
            "import-unavailable",
            {
                capabilities: getSourceCapabilitiesForAuthMode(
                    "feishu-minutes",
                    "web-reverse",
                ),
            },
        ],
    ] as Array<
        [string, Partial<DataSourceDisplayState>]
    >)("resolves %s in both languages", (state, overrides) => {
        const source = makeSource("plaud", { ...connected, ...overrides });
        const zh = getSourceStatus(source, true);
        const en = getSourceStatus(source, false);

        expect(zh.state).toBe(state);
        expect(en.state).toBe(state);
        expect(`${en.label}${en.title}${en.description}`).not.toMatch(
            /[\u4e00-\u9fff]/,
        );
    });

    it("explains why a request failed and that the draft is kept", () => {
        const failed = (kind: "save" | "test", errorCode: string | null) =>
            getSourceActionMessage({ errorCode, kind, phase: "error" }, true);

        expect(failed("save", "database-locked")).toMatchObject({
            description: "本地数据库正忙，请稍后重试。已填写的内容没有丢失。",
            title: "保存失败",
        });
        expect(failed("test", "connection-unreachable")?.description).toBe(
            "暂时连不上来源服务，请检查网络或稍后重试。",
        );
        expect(failed("test", "unknown-code")?.description).toBe(
            "请稍后重试。",
        );
        expect(failed("test", "missing-fields")?.title).toBe("信息不完整");
        expect(
            getSourceActionMessage({ kind: "test", phase: "done" }, false)
                ?.title,
        ).toBe("Connection test passed");
        expect(
            getSourceActionMessage({ kind: "save", phase: "done" }, true),
        ).toBeNull();
        expect(getSourceActionMessage(null, true)).toBeNull();
    });

    it("does not require optional fields or already saved secrets", () => {
        const source = makeSource("feishu-minutes", {
            authMode: "web-reverse",
            config: { spaceName: "cn" },
        });
        const missing = (candidate: DataSourceDisplayState) =>
            getMissingSourceFields(
                candidate,
                getProviderFormFields(candidate, {}, "zh-CN", "settings"),
            ).map((field) => field.key);

        expect(missing(source)).toEqual(["webCookie"]);
        expect(
            missing({ ...source, secretsConfigured: { webCookie: true } }),
        ).toEqual([]);
    });
});
