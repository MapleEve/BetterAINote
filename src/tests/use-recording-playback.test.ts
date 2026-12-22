import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

type Cleanup = (() => void) | undefined;

function areDependenciesEqual(
    previous: unknown[] | undefined,
    next: unknown[] | undefined,
) {
    if (previous === undefined || next === undefined) {
        return false;
    }

    if (previous.length !== next.length) {
        return false;
    }

    return previous.every((value, index) => Object.is(value, next[index]));
}

function createHookHarness() {
    type StateHook<T> = {
        kind: "state";
        setValue: (value: T | ((previous: T) => T)) => void;
        value: T;
    };
    type RefHook<T> = {
        current: {
            current: T;
        };
        kind: "ref";
    };
    type CallbackHook<T extends (...args: never[]) => unknown> = {
        deps: unknown[] | undefined;
        kind: "callback";
        value: T;
    };
    type EffectHook = {
        cleanup?: Cleanup;
        deps: unknown[] | undefined;
        effect: () => Cleanup;
        kind: "effect";
        pending: boolean;
    };
    type SyncExternalStoreHook<T> = {
        cleanup?: Cleanup;
        getSnapshot: () => T;
        kind: "sync-external-store";
        pending: boolean;
        subscribe: (listener: () => void) => () => void;
        value: T;
    };
    type HookEntry =
        | CallbackHook<(...args: never[]) => unknown>
        | EffectHook
        | RefHook<unknown>
        | StateHook<unknown>
        | SyncExternalStoreHook<unknown>;

    let beforeEffects: ((value: unknown) => void) | undefined;
    let component: (() => unknown) | null = null;
    let hookCursor = 0;
    let hooks: HookEntry[] = [];
    let pendingRender = false;
    let result: unknown;

    const queueRender = () => {
        pendingRender = true;
    };

    const flushPendingEffects = () => {
        for (const hook of hooks) {
            if (!hook || !("pending" in hook) || !hook.pending) {
                continue;
            }

            if (typeof hook.cleanup === "function") {
                hook.cleanup();
            }

            if (hook.kind === "effect") {
                hook.cleanup = hook.effect();
            } else {
                const syncHook = hook as SyncExternalStoreHook<unknown>;
                const handleStoreChange = () => {
                    const nextValue = syncHook.getSnapshot();
                    if (!Object.is(syncHook.value, nextValue)) {
                        syncHook.value = nextValue;
                        queueRender();
                    }
                };

                syncHook.cleanup = syncHook.subscribe(handleStoreChange);
                handleStoreChange();
            }

            hook.pending = false;
        }
    };

    const renderCurrent = () => {
        if (!component) {
            throw new Error("No component is mounted");
        }

        do {
            pendingRender = false;
            hookCursor = 0;
            result = component();
            beforeEffects?.(result);
            flushPendingEffects();
        } while (pendingRender);

        return result;
    };

    const cleanupMountedHooks = () => {
        for (const hook of hooks) {
            if (
                hook &&
                "kind" in hook &&
                hook.kind === "effect" &&
                typeof hook.cleanup === "function"
            ) {
                hook.cleanup();
            }

            if (
                hook &&
                "kind" in hook &&
                hook.kind === "sync-external-store" &&
                typeof hook.cleanup === "function"
            ) {
                hook.cleanup();
            }
        }
    };

    return {
        flush() {
            if (!component || !pendingRender) {
                return result;
            }

            return renderCurrent();
        },
        getResult<T>() {
            return result as T;
        },
        reactModule: {
            useCallback<T extends (...args: never[]) => unknown>(
                callback: T,
                deps?: unknown[],
            ) {
                const hookIndex = hookCursor++;
                const currentHook = hooks[hookIndex];

                if (
                    currentHook &&
                    currentHook.kind === "callback" &&
                    areDependenciesEqual(currentHook.deps, deps)
                ) {
                    return currentHook.value as T;
                }

                hooks[hookIndex] = {
                    kind: "callback",
                    deps,
                    value: callback,
                };

                return callback;
            },
            useEffect(effect: () => Cleanup, deps?: unknown[]) {
                const hookIndex = hookCursor++;
                const currentHook = hooks[hookIndex];

                if (currentHook && currentHook.kind === "effect") {
                    currentHook.effect = effect;
                    currentHook.pending = !areDependenciesEqual(
                        currentHook.deps,
                        deps,
                    );
                    currentHook.deps = deps;
                    return;
                }

                hooks[hookIndex] = {
                    kind: "effect",
                    cleanup: undefined,
                    deps,
                    effect,
                    pending: true,
                };
            },
            useRef<T>(initialValue: T) {
                const hookIndex = hookCursor++;
                const currentHook = hooks[hookIndex];

                if (currentHook && currentHook.kind === "ref") {
                    return currentHook.current as { current: T };
                }

                const ref = { current: initialValue };
                hooks[hookIndex] = {
                    kind: "ref",
                    current: ref,
                };
                return ref;
            },
            useState<T>(initialValue: T | (() => T)) {
                const hookIndex = hookCursor++;
                const currentHook = hooks[hookIndex];

                if (currentHook && currentHook.kind === "state") {
                    return [
                        currentHook.value as T,
                        currentHook.setValue as (
                            value: T | ((previous: T) => T),
                        ) => void,
                    ] as const;
                }

                const resolvedInitialValue =
                    typeof initialValue === "function"
                        ? (initialValue as () => T)()
                        : initialValue;

                const stateHook: StateHook<T> = {
                    kind: "state",
                    value: resolvedInitialValue,
                    setValue(nextValue) {
                        const resolvedValue =
                            typeof nextValue === "function"
                                ? (nextValue as (previous: T) => T)(
                                      stateHook.value,
                                  )
                                : nextValue;

                        if (!Object.is(stateHook.value, resolvedValue)) {
                            stateHook.value = resolvedValue;
                            queueRender();
                        }
                    },
                };

                hooks[hookIndex] = stateHook as StateHook<unknown>;

                return [stateHook.value, stateHook.setValue] as const;
            },
            useSyncExternalStore<T>(
                subscribe: (listener: () => void) => () => void,
                getSnapshot: () => T,
            ) {
                const hookIndex = hookCursor++;
                const currentHook = hooks[hookIndex];

                if (currentHook && currentHook.kind === "sync-external-store") {
                    currentHook.subscribe = subscribe;
                    currentHook.getSnapshot = getSnapshot;
                    currentHook.pending =
                        currentHook.pending ||
                        currentHook.subscribe !== subscribe ||
                        currentHook.getSnapshot !== getSnapshot;
                    const nextValue = getSnapshot();
                    if (!Object.is(currentHook.value, nextValue)) {
                        currentHook.value = nextValue;
                    }
                    return currentHook.value as T;
                }

                const syncHook: SyncExternalStoreHook<T> = {
                    kind: "sync-external-store",
                    cleanup: undefined,
                    getSnapshot,
                    pending: true,
                    subscribe,
                    value: getSnapshot(),
                };
                hooks[hookIndex] = syncHook as SyncExternalStoreHook<unknown>;
                return syncHook.value;
            },
        },
        render<T>(
            nextComponent: () => T,
            options?: {
                beforeEffects?: (value: T) => void;
            },
        ) {
            component = nextComponent;
            beforeEffects = options?.beforeEffects as
                | ((value: unknown) => void)
                | undefined;
            return renderCurrent() as T;
        },
        reset() {
            cleanupMountedHooks();
            beforeEffects = undefined;
            component = null;
            hookCursor = 0;
            hooks = [];
            pendingRender = false;
            result = undefined;
        },
    };
}

type HookHarness = ReturnType<typeof createHookHarness>;

const hookHarness = vi.hoisted<HookHarness>(() => createHookHarness());
const toastError = vi.hoisted(() => vi.fn());

vi.mock("react", () => hookHarness.reactModule);
vi.mock("sonner", () => ({
    toast: {
        error: toastError,
    },
}));
vi.mock("@/lib/platform/browser-shell", () => ({
    isEditableBrowserEventTarget: () => false,
    subscribeToBrowserWindowEvent: () => () => {},
    syncBrowserAudioElementSource: (audio: { src?: string }, src: string) => {
        audio.src = src;
    },
}));

import {
    __resetPlaybackSettingsStoreForTests,
    ensurePlaybackSettingsLoaded,
    savePlaybackSettings,
} from "@/features/settings/playback-settings-store";
import { useRecordingPlayback } from "@/hooks/use-recording-playback";

type AudioEventHandler = () => void;

function createAudioElementStub() {
    const listeners = new Map<string, Set<AudioEventHandler>>();

    return {
        currentTime: 0,
        duration: 180,
        pause: vi.fn(),
        playbackRate: 1,
        play: vi.fn().mockResolvedValue(undefined),
        src: "",
        volume: 0.75,
        load: vi.fn(),
        addEventListener(event: string, listener: AudioEventHandler) {
            const handlers =
                listeners.get(event) ?? new Set<AudioEventHandler>();
            handlers.add(listener);
            listeners.set(event, handlers);
        },
        dispatch(event: string) {
            const handlers = listeners.get(event);
            if (!handlers) {
                return;
            }

            for (const handler of handlers) {
                handler();
            }
        },
        removeEventListener(event: string, listener: AudioEventHandler) {
            listeners.get(event)?.delete(listener);
        },
    };
}

describe("useRecordingPlayback", () => {
    beforeEach(() => {
        hookHarness.reset();
        __resetPlaybackSettingsStoreForTests();
    });

    afterEach(() => {
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
        hookHarness.reset();
        __resetPlaybackSettingsStoreForTests();
    });

    it("updates mounted playback state when shared settings change", async () => {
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
            .mockResolvedValueOnce(new Response(null, { status: 200 }));
        const audio = createAudioElementStub();
        const onEnded = vi.fn();

        vi.stubGlobal("fetch", fetchMock);

        hookHarness.render(
            () =>
                useRecordingPlayback({
                    audioUrl: "https://example.com/audio.mp3",
                    onEnded,
                }),
            {
                beforeEffects(playback) {
                    playback.audioRef.current =
                        audio as unknown as HTMLAudioElement;
                },
            },
        );

        await ensurePlaybackSettingsLoaded();
        hookHarness.flush();

        let playback =
            hookHarness.getResult<ReturnType<typeof useRecordingPlayback>>();

        expect(playback.volume).toBe(75);
        expect(playback.playbackSpeedLabel).toBe("1.0×");

        audio.dispatch("ended");
        expect(onEnded).not.toHaveBeenCalled();

        await savePlaybackSettings({
            defaultPlaybackSpeed: 1.5,
            defaultVolume: 35,
            autoPlayNext: true,
        });
        hookHarness.flush();

        playback =
            hookHarness.getResult<ReturnType<typeof useRecordingPlayback>>();

        expect(playback.volume).toBe(35);
        expect(playback.playbackSpeedLabel).toBe("1.5×");
        expect(audio.volume).toBeCloseTo(0.35);
        expect(audio.playbackRate).toBe(1.5);

        audio.dispatch("ended");
        expect(onEnded).toHaveBeenCalledTimes(1);
    });

    it("cycles playback speed through the SOT options without 0.5x", async () => {
        const fetchMock = vi
            .fn<typeof fetch>()
            .mockResolvedValueOnce(
                new Response(
                    JSON.stringify({
                        defaultPlaybackSpeed: 2.0,
                        defaultVolume: 75,
                        autoPlayNext: false,
                    }),
                    {
                        status: 200,
                        headers: { "Content-Type": "application/json" },
                    },
                ),
            )
            // Cycling now saves the chosen speed as the playback default.
            .mockResolvedValue(new Response(null, { status: 200 }));
        const audio = createAudioElementStub();

        vi.stubGlobal("fetch", fetchMock);

        hookHarness.render(
            () =>
                useRecordingPlayback({
                    audioUrl: "https://example.com/audio.mp3",
                }),
            {
                beforeEffects(playback) {
                    playback.audioRef.current =
                        audio as unknown as HTMLAudioElement;
                },
            },
        );

        await ensurePlaybackSettingsLoaded();
        hookHarness.flush();

        let playback =
            hookHarness.getResult<ReturnType<typeof useRecordingPlayback>>();
        expect(playback.playbackSpeedLabel).toBe("2.0×");

        playback.cyclePlaybackSpeed();
        hookHarness.flush();
        playback =
            hookHarness.getResult<ReturnType<typeof useRecordingPlayback>>();

        expect(playback.playbackSpeedLabel).toBe("0.75×");
        expect(audio.playbackRate).toBe(0.75);
        await vi.waitFor(() =>
            expect(fetchMock).toHaveBeenLastCalledWith(
                "/api/settings/playback",
                expect.objectContaining({
                    body: JSON.stringify({ defaultPlaybackSpeed: 0.75 }),
                    method: "PUT",
                }),
            ),
        );
    });

    it("persists player speed and coalesced volume changes as playback defaults", async () => {
        vi.useFakeTimers();
        try {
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
                .mockResolvedValue(new Response(null, { status: 200 }));
            const audio = createAudioElementStub();
            vi.stubGlobal("fetch", fetchMock);

            hookHarness.render(
                () =>
                    useRecordingPlayback({
                        audioUrl: "https://example.com/audio.mp3",
                    }),
                {
                    beforeEffects(playback) {
                        playback.audioRef.current =
                            audio as unknown as HTMLAudioElement;
                    },
                },
            );
            await ensurePlaybackSettingsLoaded();
            hookHarness.flush();

            let playback =
                hookHarness.getResult<
                    ReturnType<typeof useRecordingPlayback>
                >();
            playback.cyclePlaybackSpeed();
            hookHarness.flush();
            await vi.waitFor(() =>
                expect(fetchMock).toHaveBeenCalledWith(
                    "/api/settings/playback",
                    expect.objectContaining({
                        body: JSON.stringify({ defaultPlaybackSpeed: 1.25 }),
                        method: "PUT",
                    }),
                ),
            );

            playback =
                hookHarness.getResult<
                    ReturnType<typeof useRecordingPlayback>
                >();
            playback.setVolume(40);
            hookHarness.flush();
            playback =
                hookHarness.getResult<
                    ReturnType<typeof useRecordingPlayback>
                >();
            playback.setVolume(140);
            hookHarness.flush();
            playback =
                hookHarness.getResult<
                    ReturnType<typeof useRecordingPlayback>
                >();
            expect(playback.volume).toBe(100);
            expect(audio.volume).toBe(1);
            const putsBeforeDebounce = fetchMock.mock.calls.length;

            await vi.advanceTimersByTimeAsync(400);
            const volumePuts = fetchMock.mock.calls
                .slice(putsBeforeDebounce)
                .map(([, init]) => init?.body);
            expect(volumePuts).toEqual([
                JSON.stringify({ defaultVolume: 100 }),
            ]);
        } finally {
            vi.useRealTimers();
        }
    });

    it("keeps mute transient across speed saves, flushes pending volume on unmount and reports save failures", async () => {
        vi.useFakeTimers();
        const consoleError = vi
            .spyOn(console, "error")
            .mockImplementation(() => {});
        try {
            const fetchMock = vi
                .fn<typeof fetch>()
                .mockResolvedValueOnce(
                    new Response(
                        JSON.stringify({
                            defaultPlaybackSpeed: 1.0,
                            defaultVolume: 60,
                            autoPlayNext: false,
                        }),
                        {
                            status: 200,
                            headers: { "Content-Type": "application/json" },
                        },
                    ),
                )
                .mockResolvedValue(new Response(null, { status: 200 }));
            const audio = createAudioElementStub();
            vi.stubGlobal("fetch", fetchMock);
            hookHarness.render(
                () =>
                    useRecordingPlayback({
                        audioUrl: "https://example.com/audio.mp3",
                    }),
                {
                    beforeEffects(playback) {
                        playback.audioRef.current =
                            audio as unknown as HTMLAudioElement;
                    },
                },
            );
            await ensurePlaybackSettingsLoaded();
            hookHarness.flush();
            const current = () =>
                hookHarness.getResult<
                    ReturnType<typeof useRecordingPlayback>
                >();

            current().setVolume(0, { persist: false });
            hookHarness.flush();
            current().cyclePlaybackSpeed();
            hookHarness.flush();
            await vi.advanceTimersByTimeAsync(400);
            hookHarness.flush();
            expect(current().volume).toBe(0);
            expect(current().playbackSpeedLabel).toBe("1.25×");
            const bodies = () =>
                fetchMock.mock.calls.slice(1).map(([, init]) => init?.body);
            expect(bodies()).toEqual([
                JSON.stringify({ defaultPlaybackSpeed: 1.25 }),
            ]);

            current().setVolume(30);
            hookHarness.flush();
            current().setVolume(0, { persist: false });
            hookHarness.flush();
            await vi.advanceTimersByTimeAsync(400);
            hookHarness.flush();
            expect(current().volume).toBe(0);
            expect(bodies()).toEqual([
                JSON.stringify({ defaultPlaybackSpeed: 1.25 }),
            ]);

            current().setVolume(45);
            hookHarness.flush();
            hookHarness.reset();
            await vi.advanceTimersByTimeAsync(0);
            expect(bodies()).toEqual([
                JSON.stringify({ defaultPlaybackSpeed: 1.25 }),
                JSON.stringify({ defaultVolume: 45 }),
            ]);

            hookHarness.render(
                () =>
                    useRecordingPlayback({
                        audioUrl: "https://example.com/audio.mp3",
                    }),
                {
                    beforeEffects(playback) {
                        playback.audioRef.current =
                            audio as unknown as HTMLAudioElement;
                    },
                },
            );
            hookHarness.flush();
            fetchMock.mockResolvedValueOnce(
                new Response(JSON.stringify({ error: "nope" }), {
                    status: 500,
                }),
            );
            current().cyclePlaybackSpeed();
            hookHarness.flush();
            await vi.waitFor(() =>
                expect(toastError).toHaveBeenCalledWith(
                    "Failed to save playback settings",
                    expect.objectContaining({
                        id: "recording-player-settings-error",
                    }),
                ),
            );
        } finally {
            hookHarness.reset();
            await vi.runAllTimersAsync();
            toastError.mockClear();
            consoleError.mockRestore();
            vi.useRealTimers();
        }
    });

    it("serializes delayed setting saves so only the newest player state is written or kept", async () => {
        vi.useFakeTimers();
        const consoleError = vi
            .spyOn(console, "error")
            .mockImplementation(() => {});
        const deferredPuts: Array<{
            body: unknown;
            resolve: (response: Response) => void;
        }> = [];
        const fetchMock = vi.fn<typeof fetch>((_input, init) => {
            if (init?.method !== "PUT") {
                return Promise.resolve(
                    new Response(
                        JSON.stringify({
                            defaultPlaybackSpeed: 1.0,
                            defaultVolume: 60,
                            autoPlayNext: false,
                        }),
                        {
                            status: 200,
                            headers: { "Content-Type": "application/json" },
                        },
                    ),
                );
            }
            return new Promise<Response>((resolve) => {
                deferredPuts.push({ body: init.body, resolve });
            });
        });
        vi.stubGlobal("fetch", fetchMock);
        const audio = createAudioElementStub();
        let audioUrl = "https://example.com/first.mp3";
        const component = () => useRecordingPlayback({ audioUrl });
        const options = {
            beforeEffects(playback: ReturnType<typeof useRecordingPlayback>) {
                playback.audioRef.current =
                    audio as unknown as HTMLAudioElement;
            },
        };
        const current = () =>
            hookHarness.getResult<ReturnType<typeof useRecordingPlayback>>();
        const settle = async (index: number, ok: boolean) => {
            deferredPuts[index]?.resolve(
                ok
                    ? new Response(null, { status: 200 })
                    : new Response(JSON.stringify({ error: "nope" }), {
                          status: 500,
                      }),
            );
            await vi.advanceTimersByTimeAsync(0);
            hookHarness.flush();
        };
        try {
            hookHarness.render(component, options);
            await ensurePlaybackSettingsLoaded();
            hookHarness.flush();
            expect(current().volume).toBe(60);

            // Three quick speed clicks: one PUT in flight, the newest queued.
            current().cyclePlaybackSpeed();
            hookHarness.flush();
            current().cyclePlaybackSpeed();
            hookHarness.flush();
            current().cyclePlaybackSpeed();
            hookHarness.flush();
            expect(current().playbackSpeedLabel).toBe("2.0×");
            expect(deferredPuts.map((put) => put.body)).toEqual([
                JSON.stringify({ defaultPlaybackSpeed: 1.25 }),
            ]);

            // The stale first write fails; the player keeps the newest speed
            // and the queue sends that newest value, never the middle one.
            await settle(0, false);
            expect(current().playbackSpeedLabel).toBe("2.0×");
            expect(toastError).toHaveBeenCalledTimes(1);
            expect(deferredPuts.map((put) => put.body)).toEqual([
                JSON.stringify({ defaultPlaybackSpeed: 1.25 }),
                JSON.stringify({ defaultPlaybackSpeed: 2.0 }),
            ]);
            await settle(1, true);
            expect(current().playbackSpeedLabel).toBe("2.0×");

            // A volume drag waits, a speed save lands meanwhile, and the
            // player's newer volume is not reset from the store.
            current().setVolume(30);
            hookHarness.flush();
            current().cyclePlaybackSpeed();
            hookHarness.flush();
            await settle(2, true);
            expect(current().volume).toBe(30);
            expect(current().playbackSpeedLabel).toBe("0.75×");

            // Switching recordings keeps the pending drag and still saves the
            // latest value; a mute before the flush is never written.
            current().setVolume(40);
            hookHarness.flush();
            audioUrl = "https://example.com/second.mp3";
            hookHarness.render(component, options);
            expect(current().volume).toBe(40);
            await vi.advanceTimersByTimeAsync(400);
            hookHarness.flush();
            expect(deferredPuts.at(-1)?.body).toBe(
                JSON.stringify({ defaultVolume: 40 }),
            );
            current().setVolume(50);
            hookHarness.flush();
            current().setVolume(0, { persist: false });
            hookHarness.flush();
            await vi.advanceTimersByTimeAsync(400);
            await settle(deferredPuts.length - 1, false);
            expect(current().volume).toBe(0);
            expect(deferredPuts.map((put) => put.body)).not.toContain(
                JSON.stringify({ defaultVolume: 50 }),
            );

            // Unmount flushes only the newest pending drag value.
            current().setVolume(20);
            hookHarness.flush();
            current().setVolume(25);
            hookHarness.flush();
            hookHarness.reset();
            await vi.advanceTimersByTimeAsync(0);
            expect(deferredPuts.at(-1)?.body).toBe(
                JSON.stringify({ defaultVolume: 25 }),
            );
            expect(deferredPuts.map((put) => put.body)).not.toContain(
                JSON.stringify({ defaultVolume: 20 }),
            );
        } finally {
            for (const put of deferredPuts) {
                put.resolve(new Response(null, { status: 200 }));
            }
            hookHarness.reset();
            await vi.runAllTimersAsync();
            toastError.mockClear();
            consoleError.mockRestore();
            vi.useRealTimers();
        }
    });

    it("applies settings changed elsewhere while the player has no save pending", async () => {
        const fetchMock = vi
            .fn<typeof fetch>()
            .mockResolvedValueOnce(
                new Response(
                    JSON.stringify({
                        defaultPlaybackSpeed: 1.0,
                        defaultVolume: 60,
                        autoPlayNext: false,
                    }),
                    {
                        status: 200,
                        headers: { "Content-Type": "application/json" },
                    },
                ),
            )
            .mockResolvedValue(new Response(null, { status: 200 }));
        vi.stubGlobal("fetch", fetchMock);
        hookHarness.render(() =>
            useRecordingPlayback({ audioUrl: "https://example.com/a.mp3" }),
        );
        await ensurePlaybackSettingsLoaded();
        hookHarness.flush();
        await savePlaybackSettings({
            defaultPlaybackSpeed: 1.5,
            defaultVolume: 20,
        });
        hookHarness.flush();
        const playback =
            hookHarness.getResult<ReturnType<typeof useRecordingPlayback>>();
        expect(playback.volume).toBe(20);
        expect(playback.playbackSpeedLabel).toBe("1.5×");
    });

    it("does not surface browser playback aborts as user-facing failures", async () => {
        const consoleError = vi
            .spyOn(console, "error")
            .mockImplementation(() => {});
        const audio = createAudioElementStub();
        audio.play.mockRejectedValueOnce(
            Object.assign(new Error("The play request was interrupted"), {
                name: "AbortError",
            }),
        );

        hookHarness.render(
            () =>
                useRecordingPlayback({
                    audioUrl: "https://example.com/audio.mp3",
                }),
            {
                beforeEffects(playback) {
                    playback.audioRef.current =
                        audio as unknown as HTMLAudioElement;
                },
            },
        );

        const playback =
            hookHarness.getResult<ReturnType<typeof useRecordingPlayback>>();
        playback.togglePlayPause();
        await Promise.resolve();

        expect(consoleError).not.toHaveBeenCalled();
        expect(toastError).not.toHaveBeenCalled();
    });

    it("surfaces non-abort playback failures through the SOT toast lane", async () => {
        const consoleError = vi
            .spyOn(console, "error")
            .mockImplementation(() => {});
        const audio = createAudioElementStub();
        const playError = Object.assign(new Error("play blocked"), {
            name: "NotAllowedError",
        });
        audio.play.mockRejectedValueOnce(playError);

        hookHarness.render(
            () =>
                useRecordingPlayback({
                    audioUrl: "https://example.com/audio.mp3",
                }),
            {
                beforeEffects(playback) {
                    playback.audioRef.current =
                        audio as unknown as HTMLAudioElement;
                },
            },
        );

        const playback =
            hookHarness.getResult<ReturnType<typeof useRecordingPlayback>>();
        playback.togglePlayPause();
        await Promise.resolve();
        await Promise.resolve();

        expect(consoleError).toHaveBeenCalledWith(
            "Error playing audio:",
            playError,
        );
        expect(toastError).toHaveBeenCalledWith("Failed to play audio", {
            duration: 10_000,
            id: "recording-player-playback-error",
        });
    });
});
