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
const pressKey = vi.hoisted(() => ({
    handledElsewhere: false,
    listener: null as ((event: unknown) => void) | null,
}));
vi.mock("@/lib/platform/browser-shell", () => ({
    isBrowserKeyHandledElsewhere: () => pressKey.handledElsewhere,
    isEditableBrowserEventTarget: () => false,
    subscribeToBrowserWindowEvent: (
        _name: string,
        listener: (event: unknown) => void,
    ) => {
        pressKey.listener = listener;
        return () => {};
    },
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

    it("does not touch state or listeners when only the ended callback changes", async () => {
        vi.stubGlobal(
            "fetch",
            vi.fn<typeof fetch>().mockImplementation(async () =>
                Response.json({
                    defaultPlaybackSpeed: 1.0,
                    defaultVolume: 75,
                    autoPlayNext: true,
                }),
            ),
        );
        const audio = createAudioElementStub();
        const addListener = vi.spyOn(audio, "addEventListener");
        let durationReads = 0;
        Object.defineProperty(audio, "duration", {
            get() {
                durationReads += 1;
                return 180;
            },
        });
        const ended: number[] = [];
        let renders = 0;
        // Like the dashboard, pass a new callback on every render.
        const render = () =>
            hookHarness.render(
                () => {
                    renders += 1;
                    const current = renders;
                    return useRecordingPlayback({
                        audioUrl: "https://example.com/audio.mp3",
                        onEnded: () => ended.push(current),
                    });
                },
                {
                    beforeEffects: (result) => {
                        result.audioRef.current =
                            audio as unknown as HTMLAudioElement;
                    },
                },
            );

        render();
        await ensurePlaybackSettingsLoaded();
        hookHarness.flush();
        const listeners = addListener.mock.calls.length;
        const reads = durationReads;
        render();
        render();

        expect(addListener).toHaveBeenCalledTimes(listeners);
        expect(durationReads).toBe(reads);
        // The one listener still calls the newest callback, once.
        audio.dispatch("ended");
        expect(ended).toEqual([renders]);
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
        const fetchMock = vi.fn<typeof fetch>().mockResolvedValueOnce(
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
        );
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

describe("useRecordingPlayback local player state", () => {
    type Playback = ReturnType<typeof useRecordingPlayback>;
    type AudioStub = ReturnType<typeof createAudioElementStub>;

    let audio: AudioStub | null;
    let audioUrl: string;
    let fetchMock: ReturnType<typeof vi.fn<typeof fetch>>;
    let finishLoad: () => Promise<void>;

    const player = () => hookHarness.getResult<Playback>();
    const render = () =>
        hookHarness.render(() => useRecordingPlayback({ audioUrl }), {
            beforeEffects(playback) {
                playback.audioRef.current =
                    audio as unknown as HTMLAudioElement;
            },
        });
    const act = (action: () => void) => {
        action();
        hookHarness.flush();
    };
    const press = (key: string) =>
        act(() => pressKey.listener?.({ key, preventDefault() {} }));

    beforeEach(() => {
        hookHarness.reset();
        __resetPlaybackSettingsStoreForTests();
        pressKey.handledElsewhere = false;
        audio = createAudioElementStub();
        audio.volume = 1;
        audioUrl = "https://example.com/first.mp3";
        let resolveLoad: (response: Response) => void = () => {};
        fetchMock = vi.fn<typeof fetch>((_input, init) =>
            init?.method === "PUT"
                ? Promise.resolve(new Response(null, { status: 200 }))
                : new Promise((resolve) => {
                      resolveLoad = resolve;
                  }),
        );
        vi.stubGlobal("fetch", fetchMock);
        finishLoad = async () => {
            resolveLoad(
                Response.json({
                    defaultPlaybackSpeed: 1.5,
                    defaultVolume: 40,
                    autoPlayNext: false,
                }),
            );
            await ensurePlaybackSettingsLoaded();
            hookHarness.flush();
        };
    });

    afterEach(() => {
        hookHarness.reset();
        __resetPlaybackSettingsStoreForTests();
        vi.unstubAllGlobals();
    });

    it("matches the shown volume and speed when the audio element mounts late or is replaced", async () => {
        audio = null;
        render();
        await finishLoad();
        expect(player().volume).toBe(40);

        for (const url of ["first", "second"]) {
            audio = createAudioElementStub();
            audio.volume = 1;
            audioUrl = `https://example.com/${url}.mp3`;
            render();
            expect(audio).toMatchObject({
                volume: 0.4,
                playbackRate: 1.5,
                defaultPlaybackRate: 1.5,
            });
        }
    });

    it("keeps player changes local and returns to the saved defaults on a new mount", async () => {
        render();
        await finishLoad();
        act(() => player().setVolume(20));
        act(() => player().cyclePlaybackSpeed());
        press("ArrowUp");
        act(() => player().toggleMute());
        expect(player().volume).toBe(0);
        expect(player().playbackSpeedLabel).toBe("2.0×");
        expect(
            fetchMock.mock.calls.filter(([, init]) => init?.method === "PUT"),
        ).toEqual([]);

        hookHarness.reset();
        render();
        hookHarness.flush();
        expect(player().volume).toBe(40);
        expect(player().playbackSpeedLabel).toBe("1.5×");
    });

    it("does not let late defaults undo a change already made in the player", async () => {
        render();
        act(() => player().setVolume(20));
        await finishLoad();
        expect(player().volume).toBe(20);
        expect(player().playbackSpeedLabel).toBe("1.5×");
    });

    it("restores the volume from before the mute", async () => {
        render();
        await finishLoad();
        act(() => player().setVolume(35));
        act(() => player().toggleMute());
        expect(audio?.volume).toBe(0);
        act(() => player().toggleMute());
        expect(player().volume).toBe(35);
        expect(audio?.volume).toBe(0.35);
    });

    it("ignores shortcut keys that another control handled", async () => {
        render();
        await finishLoad();
        pressKey.handledElsewhere = true;
        for (const key of ["ArrowUp", "ArrowDown", "ArrowRight", " "]) {
            press(key);
        }
        expect(player().volume).toBe(40);
        expect(player().currentTime).toBe(0);
        expect(audio?.play).not.toHaveBeenCalled();

        pressKey.handledElsewhere = false;
        press("ArrowUp");
        expect(player().volume).toBe(45);
    });
});
