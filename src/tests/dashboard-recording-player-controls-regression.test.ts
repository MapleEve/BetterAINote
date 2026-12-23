import type { ComponentProps, ReactElement } from "react";
import { describe, expect, it, vi } from "vitest";
import { PlayerControls } from "@/components/business/player-controls";

type Props = Record<string, unknown>;

const LABELS = {
    back: "Back",
    forward: "Forward",
    pause: "Pause",
    play: "Play",
    progress: "Progress",
    speed: "Speed",
    toggleMute: "Mute",
    volume: "Volume",
    volumeLevel: "Volume 75",
};

function findElement(
    node: unknown,
    attribute: string,
    value: string,
): ReactElement<Props> | undefined {
    if (Array.isArray(node)) {
        for (const child of node) {
            const match = findElement(child, attribute, value);
            if (match) return match;
        }
        return undefined;
    }
    if (!node || typeof node !== "object") return undefined;
    const element = node as ReactElement<Props>;
    if (element.props?.[attribute] === value) return element;
    return findElement(element.props?.children, attribute, value);
}

function renderControls(
    overrides: Partial<ComponentProps<typeof PlayerControls>> = {},
) {
    const props = {
        currentTimeLabel: "01:05",
        durationLabel: "02:10",
        isPlaying: false,
        labels: LABELS,
        onCyclePlaybackSpeed: vi.fn(),
        onSeekBySeconds: vi.fn(),
        onSeekToPercent: vi.fn(),
        onToggleMute: vi.fn(),
        onTogglePlayPause: vi.fn(),
        onVolumeChange: vi.fn(),
        onVolumeOpenChange: vi.fn(),
        progress: 50,
        speedLabel: "1.0×",
        volume: 75,
        volumeOpen: false,
        ...overrides,
    };
    const tree = PlayerControls(props);
    const find = (attribute: string, value: string) => {
        const element = findElement(tree, attribute, value);
        if (!element) throw new Error(`Missing ${attribute}=${value}`);
        return element.props;
    };
    return { find, props };
}

describe("dashboard recording player controls behavior", () => {
    it("skips back and forward by five seconds", () => {
        const { find, props } = renderControls();

        for (const [label, seconds] of [
            [LABELS.back, -5],
            [LABELS.forward, 5],
        ] as const) {
            const button = find("aria-label", label);
            expect(button.disabled).toBe(false);
            (button.onClick as () => void)();
            expect(props.onSeekBySeconds).toHaveBeenLastCalledWith(seconds);
        }
        expect(props.onSeekBySeconds).toHaveBeenCalledTimes(2);
    });

    it("moves the seek position with the keyboard and leaves other keys alone", () => {
        const { find, props } = renderControls();
        const press = find("aria-label", LABELS.progress).onKeyDown as (event: {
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
            press({ key, preventDefault });
            expect(props.onSeekToPercent).toHaveBeenLastCalledWith(percent);
            expect(preventDefault).toHaveBeenCalledOnce();
        }

        const preventDefault = vi.fn();
        press({ key: "Tab", preventDefault });
        expect(preventDefault).not.toHaveBeenCalled();
        expect(props.onSeekToPercent).toHaveBeenCalledTimes(4);
    });

    it("names the play button after what it does next", () => {
        const paused = renderControls();
        (paused.find("aria-label", LABELS.play).onClick as () => void)();
        expect(paused.props.onTogglePlayPause).toHaveBeenCalledOnce();

        const playing = renderControls({ isPlaying: true });
        (playing.find("aria-label", LABELS.pause).onClick as () => void)();
        expect(playing.props.onTogglePlayPause).toHaveBeenCalledOnce();
    });

    it("changes speed and volume, and reports a muted volume as pressed", () => {
        const { find, props } = renderControls();
        (find("aria-label", LABELS.speed).onClick as () => void)();
        expect(props.onCyclePlaybackSpeed).toHaveBeenCalledOnce();
        expect(find("aria-label", LABELS.toggleMute)["aria-pressed"]).toBe(
            false,
        );
        (find("aria-label", LABELS.toggleMute).onClick as () => void)();
        expect(props.onToggleMute).toHaveBeenCalledOnce();
        (
            find("data-control", "dashboard-player-volume-slider")
                .onValueChange as (value: number[]) => void
        )([30]);
        expect(props.onVolumeChange).toHaveBeenCalledWith(30);

        const muted = renderControls({ volume: 0 });
        expect(
            muted.find("aria-label", LABELS.toggleMute)["aria-pressed"],
        ).toBe(true);
    });

    it("shows real times with audio and dashes without it", () => {
        const ready = renderControls();
        expect(
            ready.find("data-part", "dashboard-player-current-time").children,
        ).toBe("01:05");
        expect(
            ready.find("data-part", "dashboard-player-duration").children,
        ).toBe("02:10");

        const { find } = renderControls({ disabled: true });
        for (const part of ["current-time", "duration"]) {
            expect(find("data-part", `dashboard-player-${part}`).children).toBe(
                "—",
            );
        }
        for (const label of [
            LABELS.back,
            LABELS.play,
            LABELS.forward,
            LABELS.progress,
            LABELS.speed,
            LABELS.volumeLevel,
        ]) {
            expect(find("aria-label", label).disabled).toBe(true);
        }
    });
});
