import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
    __resetPlaybackSettingsStoreForTests,
    ensurePlaybackSettingsLoaded,
    getPlaybackSettingsStoreSnapshot,
    savePlaybackSettings,
} from "@/features/settings/playback-settings-store";
import { PLAYBACK_SPEED_OPTIONS } from "@/services/playback-settings";

describe("playback settings store", () => {
    beforeEach(() => {
        __resetPlaybackSettingsStoreForTests();
    });

    afterEach(() => {
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
        __resetPlaybackSettingsStoreForTests();
    });

    it("exposes only the SOT playback speed options", () => {
        expect([...PLAYBACK_SPEED_OPTIONS]).toEqual([
            0.75, 1.0, 1.25, 1.5, 2.0,
        ]);
        expect([...PLAYBACK_SPEED_OPTIONS]).not.toEqual(
            expect.arrayContaining([0.5]),
        );
    });

    it("normalizes removed playback speeds to the default speed", async () => {
        const fetchMock = vi.fn<typeof fetch>().mockResolvedValueOnce(
            new Response(
                JSON.stringify({
                    defaultPlaybackSpeed: 0.5,
                    defaultVolume: 55,
                    autoPlayNext: true,
                }),
                {
                    status: 200,
                    headers: { "Content-Type": "application/json" },
                },
            ),
        );
        vi.stubGlobal("fetch", fetchMock);

        await expect(ensurePlaybackSettingsLoaded()).resolves.toEqual({
            defaultPlaybackSpeed: 1.0,
            defaultVolume: 55,
            autoPlayNext: true,
        });
    });

    it("loads playback settings once and shares the loaded snapshot", async () => {
        const fetchMock = vi.fn<typeof fetch>().mockResolvedValueOnce(
            new Response(
                JSON.stringify({
                    defaultPlaybackSpeed: 1.25,
                    defaultVolume: 55,
                    autoPlayNext: true,
                }),
                {
                    status: 200,
                    headers: { "Content-Type": "application/json" },
                },
            ),
        );
        vi.stubGlobal("fetch", fetchMock);

        const firstLoad = ensurePlaybackSettingsLoaded();
        const secondLoad = ensurePlaybackSettingsLoaded();

        expect(firstLoad).toBe(secondLoad);

        await expect(firstLoad).resolves.toEqual({
            defaultPlaybackSpeed: 1.25,
            defaultVolume: 55,
            autoPlayNext: true,
        });

        expect(fetchMock).toHaveBeenCalledTimes(1);
        expect(getPlaybackSettingsStoreSnapshot()).toMatchObject({
            hasLoaded: true,
            isLoading: false,
            isSaving: false,
            settings: {
                defaultPlaybackSpeed: 1.25,
                defaultVolume: 55,
                autoPlayNext: true,
            },
        });
    });

    it("rolls back optimistic playback updates when saving fails", async () => {
        const fetchMock = vi
            .fn<typeof fetch>()
            .mockResolvedValueOnce(
                new Response(
                    JSON.stringify({
                        defaultPlaybackSpeed: 1.0,
                        defaultVolume: 75,
                        autoPlayNext: false,
                    }),
                    {
                        status: 200,
                        headers: { "Content-Type": "application/json" },
                    },
                ),
            )
            .mockResolvedValueOnce(
                new Response(
                    JSON.stringify({
                        error: "Failed to update playback settings",
                    }),
                    {
                        status: 500,
                        headers: { "Content-Type": "application/json" },
                    },
                ),
            );
        vi.stubGlobal("fetch", fetchMock);

        await ensurePlaybackSettingsLoaded();

        const savePromise = savePlaybackSettings({
            defaultPlaybackSpeed: 1.5,
            autoPlayNext: true,
        });

        expect(getPlaybackSettingsStoreSnapshot()).toMatchObject({
            isSaving: true,
            settings: {
                defaultPlaybackSpeed: 1.5,
                defaultVolume: 75,
                autoPlayNext: true,
            },
        });

        await expect(savePromise).rejects.toThrow(
            "Failed to update playback settings",
        );

        expect(getPlaybackSettingsStoreSnapshot()).toMatchObject({
            hasLoaded: true,
            isSaving: false,
            settings: {
                defaultPlaybackSpeed: 1.0,
                defaultVolume: 75,
                autoPlayNext: false,
            },
        });
    });

    it("treats the store as loaded after a successful save following a failed initial load", async () => {
        const fetchMock = vi
            .fn<typeof fetch>()
            .mockResolvedValueOnce(
                new Response(
                    JSON.stringify({
                        error: "Failed to fetch playback settings",
                    }),
                    {
                        status: 500,
                        headers: { "Content-Type": "application/json" },
                    },
                ),
            )
            .mockResolvedValueOnce(new Response(null, { status: 200 }));
        vi.stubGlobal("fetch", fetchMock);

        await expect(ensurePlaybackSettingsLoaded()).rejects.toThrow(
            "Failed to fetch playback settings",
        );

        expect(getPlaybackSettingsStoreSnapshot()).toMatchObject({
            hasLoaded: false,
            isLoading: false,
            isSaving: false,
            loadError: "Failed to fetch playback settings",
            settings: {
                defaultPlaybackSpeed: 1.0,
                defaultVolume: 80,
                autoPlayNext: false,
            },
        });

        await expect(
            savePlaybackSettings({
                defaultPlaybackSpeed: 1.5,
            }),
        ).resolves.toBeUndefined();

        expect(getPlaybackSettingsStoreSnapshot()).toMatchObject({
            hasLoaded: true,
            isLoading: false,
            isSaving: false,
            loadError: null,
            settings: {
                defaultPlaybackSpeed: 1.5,
                defaultVolume: 80,
                autoPlayNext: false,
            },
        });

        await expect(ensurePlaybackSettingsLoaded()).resolves.toEqual({
            defaultPlaybackSpeed: 1.5,
            defaultVolume: 80,
            autoPlayNext: false,
        });
        expect(fetchMock).toHaveBeenCalledTimes(2);
    });

    describe("overlapping writes", () => {
        const loaded = {
            defaultPlaybackSpeed: 1.0,
            defaultVolume: 60,
            autoPlayNext: false,
        } as const;

        function stubDeferredFetch() {
            const requests: Array<{
                body: unknown;
                respond: (response: Response) => void;
            }> = [];
            vi.stubGlobal(
                "fetch",
                vi.fn<typeof fetch>(
                    (_input, init) =>
                        new Promise((resolve) => {
                            requests.push({
                                body: init?.body
                                    ? JSON.parse(String(init.body))
                                    : null,
                                respond: resolve,
                            });
                        }),
                ),
            );
            return requests;
        }

        const ok = () => new Response(null, { status: 200 });
        const failed = () => Response.json({ error: "nope" }, { status: 500 });

        async function loadWith(
            requests: ReturnType<typeof stubDeferredFetch>,
        ) {
            const load = ensurePlaybackSettingsLoaded();
            requests[0].respond(Response.json(loaded));
            await load;
            requests.length = 0;
        }

        it("sends one write at a time and skips values that were replaced", async () => {
            const requests = stubDeferredFetch();
            await loadWith(requests);
            const saves = [
                savePlaybackSettings({ defaultVolume: 10 }),
                savePlaybackSettings({ defaultVolume: 20, autoPlayNext: true }),
                savePlaybackSettings({ defaultVolume: 30 }),
            ];
            expect(requests.map(({ body }) => body)).toEqual([
                { defaultVolume: 10 },
            ]);
            requests[0].respond(ok());
            await saves[0];
            await vi.waitFor(() => expect(requests).toHaveLength(2));
            expect(requests[1].body).toEqual({ autoPlayNext: true });
            requests[1].respond(ok());
            await saves[1];
            await vi.waitFor(() => expect(requests).toHaveLength(3));
            expect(requests[2].body).toEqual({ defaultVolume: 30 });
            requests[2].respond(ok());
            await saves[2];
            expect(getPlaybackSettingsStoreSnapshot()).toMatchObject({
                isSaving: false,
                settings: { defaultVolume: 30, autoPlayNext: true },
            });
        });

        it("rolls back to the last saved value, not to another failed one", async () => {
            const requests = stubDeferredFetch();
            await loadWith(requests);
            const first = savePlaybackSettings({ defaultVolume: 10 });
            const second = savePlaybackSettings({ defaultVolume: 20 });
            requests[0].respond(failed());
            await expect(first).rejects.toThrow("nope");
            expect(
                getPlaybackSettingsStoreSnapshot().settings.defaultVolume,
            ).toBe(20);
            await vi.waitFor(() => expect(requests).toHaveLength(2));
            requests[1].respond(failed());
            await expect(second).rejects.toThrow("nope");
            expect(
                getPlaybackSettingsStoreSnapshot().settings.defaultVolume,
            ).toBe(60);
        });

        it("keeps a value saved while the initial load was still running", async () => {
            const requests = stubDeferredFetch();
            const load = ensurePlaybackSettingsLoaded();
            const save = savePlaybackSettings({ defaultVolume: 25 });
            requests[1].respond(ok());
            await save;
            expect(getPlaybackSettingsStoreSnapshot().hasLoaded).toBe(false);
            requests[0].respond(
                Response.json({ ...loaded, defaultPlaybackSpeed: 1.5 }),
            );
            await load;
            expect(getPlaybackSettingsStoreSnapshot()).toMatchObject({
                hasLoaded: true,
                settings: { defaultVolume: 25, defaultPlaybackSpeed: 1.5 },
            });
        });
    });
});
