import type { ReactElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const playbackState = vi.hoisted(() => ({
    value: null as Record<string, unknown> | null,
}));

const reactHarness = vi.hoisted(() => {
    let cursor = 0;
    let slots: unknown[] = [];

    return {
        beginRender() {
            cursor = 0;
        },
        flushEffects() {},
        reset() {
            cursor = 0;
            slots = [];
        },
        useEffect(effect: () => void) {
            effect();
        },
        useState<T>(initialValue: T | (() => T)) {
            const index = cursor++;
            if (index in slots) {
                return [
                    slots[index] as T,
                    (nextValue: T | ((previous: T) => T)) => {
                        const previous = slots[index] as T;
                        slots[index] =
                            typeof nextValue === "function"
                                ? (nextValue as (value: T) => T)(previous)
                                : nextValue;
                    },
                ] as const;
            }
            const value =
                typeof initialValue === "function"
                    ? (initialValue as () => T)()
                    : initialValue;
            slots[index] = value;
            return [
                value,
                (nextValue: T | ((previous: T) => T)) => {
                    const previous = slots[index] as T;
                    slots[index] =
                        typeof nextValue === "function"
                            ? (nextValue as (value: T) => T)(previous)
                            : nextValue;
                },
            ] as const;
        },
    };
});

vi.mock("react", async (importOriginal) => {
    const actual = await importOriginal<typeof import("react")>();
    return {
        ...actual,
        useEffect: reactHarness.useEffect,
        useState: reactHarness.useState,
    };
});

vi.mock("@/components/language-provider", async () => {
    const { translate } =
        await vi.importActual<typeof import("@/lib/i18n")>("@/lib/i18n");
    return {
        useLanguage: () => ({
            language: "zh-CN",
            t: (key: string, values?: Record<string, string | number>) =>
                translate("zh-CN", key, values),
        }),
    };
});

vi.mock("@/hooks/use-recording-playback", () => ({
    useRecordingPlayback: () => playbackState.value,
}));

import { RecordingPlayer } from "@/features/recordings/components/recording-player";

type Props = Record<string, unknown>;

// The player passes its parts to these; they use no hooks, so the test can
// look inside them.
const OWN_COMPONENTS = new Set(["Banner", "PlayerControls", "PlayerPanel"]);

function findElement(
    node: unknown,
    predicate: (props: Props) => boolean,
): ReactElement<Props> | undefined {
    if (Array.isArray(node)) {
        for (const child of node) {
            const match = findElement(child, predicate);
            if (match) return match;
        }
        return undefined;
    }
    if (!node || typeof node !== "object") return undefined;
    const element = node as ReactElement<Props>;
    const type = element.type as unknown;
    if (typeof type === "function" && OWN_COMPONENTS.has(type.name)) {
        return findElement(
            (type as (props: Props) => unknown)(element.props),
            predicate,
        );
    }
    if (element.props && predicate(element.props)) return element;
    return findElement(element.props?.children, predicate);
}

function renderPlayer(props: Parameters<typeof RecordingPlayer>[0]) {
    reactHarness.beginRender();
    const tree = RecordingPlayer(props);
    reactHarness.flushEffects();
    return tree;
}

describe("recording player runtime interaction regression", () => {
    const recording = {
        audioUrl: "/api/recordings/rec-1/audio",
        duration: 120,
        filename: "Weekly sync",
        hasAudio: true,
        id: "rec-1",
        sourceProvider: "ticnote",
        startTime: "2026-05-01T10:00:00.000Z",
        tags: [],
    };

    beforeEach(() => {
        reactHarness.reset();
        playbackState.value = {
            audioRef: { current: { currentTime: 10 } },
            audioSrc: recording.audioUrl,
            currentTime: 10,
            cyclePlaybackSpeed: vi.fn(),
            duration: 120,
            isPlaying: false,
            playbackSpeedLabel: "1.0×",
            progress: 50,
            seekToSliderValue: vi.fn(),
            setVolume: vi.fn(),
            toggleMute: vi.fn(),
            togglePlayPause: vi.fn(),
            volume: 70,
        };
    });

    afterEach(() => {
        playbackState.value = null;
        vi.restoreAllMocks();
    });

    it("routes seek, play, speed, volume, and tag events into live callbacks", () => {
        const onToggleTagManager = vi.fn();
        const tree = renderPlayer({
            onToggleTagManager,
            recording: recording as never,
            tags: [
                {
                    color: "blue",
                    icon: "grid",
                    id: "tag-1",
                    name: "Review",
                },
            ],
        });
        const seekToSliderValue = playbackState.value
            ?.seekToSliderValue as ReturnType<typeof vi.fn>;
        const togglePlayPause = playbackState.value
            ?.togglePlayPause as ReturnType<typeof vi.fn>;
        const cyclePlaybackSpeed = playbackState.value
            ?.cyclePlaybackSpeed as ReturnType<typeof vi.fn>;
        const setVolume = playbackState.value?.setVolume as ReturnType<
            typeof vi.fn
        >;

        const back = findElement(
            tree,
            (props) => props["aria-label"] === "后退 5 秒",
        );
        (back?.props.onClick as () => void)();
        expect(seekToSliderValue).toHaveBeenLastCalledWith([100 * (5 / 120)]);

        const play = findElement(
            tree,
            (props) => props["aria-label"] === "播放",
        );
        (play?.props.onClick as () => void)();
        expect(togglePlayPause).toHaveBeenCalledOnce();

        const progress = findElement(
            tree,
            (props) => props["aria-label"] === "播放进度",
        );
        const pressSeek = progress?.props.onKeyDown as (event: {
            key: string;
            preventDefault: () => void;
        }) => void;
        for (const [key, percent] of [
            ["ArrowLeft", 45],
            ["ArrowRight", 55],
            ["Home", 0],
            ["End", 100],
        ] as const) {
            const preventDefault = vi.fn();
            pressSeek({ key, preventDefault });
            expect(seekToSliderValue).toHaveBeenLastCalledWith([percent]);
            expect(preventDefault).toHaveBeenCalledOnce();
        }

        const speed = findElement(
            tree,
            (props) => props["aria-label"] === "切换播放倍速",
        );
        (speed?.props.onClick as () => void)();
        expect(cyclePlaybackSpeed).toHaveBeenCalledOnce();

        const mute = findElement(
            tree,
            (props) => props["aria-label"] === "静音切换",
        );
        (mute?.props.onClick as () => void)();
        expect(playbackState.value?.toggleMute).toHaveBeenCalledOnce();

        const volume = findElement(
            tree,
            (props) =>
                props["aria-label"] === "音量" &&
                typeof props.onValueChange === "function",
        );
        (volume?.props.onValueChange as (nextValue: number[]) => void)([35]);
        expect(setVolume).toHaveBeenLastCalledWith(35);

        const tag = findElement(
            tree,
            (props) =>
                props["data-control"] === "recording-tag-manager" &&
                props["aria-expanded"] === false,
        );
        (tag?.props.onClick as () => void)();
        expect(onToggleTagManager).toHaveBeenCalledOnce();
    });

    it("renders native disabled semantics when the recording has no playable audio", () => {
        playbackState.value = {
            ...playbackState.value,
            audioSrc: "",
        };
        const tree = renderPlayer({
            recording: { ...recording, hasAudio: false } as never,
        });

        for (const part of ["current-time", "duration"]) {
            expect(
                findElement(
                    tree,
                    (props) =>
                        props["data-part"] === `dashboard-player-${part}`,
                )?.props.children,
            ).toBe("—");
        }

        const play = findElement(
            tree,
            (props) => props["aria-label"] === "播放",
        );
        const progress = findElement(
            tree,
            (props) => props["aria-label"] === "播放进度",
        );
        const status = findElement(tree, (props) => props.role === "status");
        expect(play?.props.disabled).toBe(true);
        expect(progress?.props.disabled).toBe(true);
        expect(status).toBeDefined();
    });
});
