import { readFileSync } from "node:fs";
import path from "node:path";
import type { ComponentProps, ReactElement } from "react";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/components/language-provider", () => ({
    useLanguage: () => ({ language: "zh-CN", t: (key: string) => key }),
}));

import { DashboardRecordingPlayerControls } from "@/features/dashboard/components/dashboard-recording-player-controls";

type Props = Record<string, unknown>;

/** Finds an element, rendering hook-free function components along the way. */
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
    if (
        typeof element.type === "function" &&
        element.type.name === "DashboardPlayerSeekSlider"
    ) {
        const render = element.type as (props: Props) => unknown;
        return findElement(render(element.props), attribute, value);
    }
    return findElement(element.props?.children, attribute, value);
}

function renderControls(
    overrides: Partial<
        ComponentProps<typeof DashboardRecordingPlayerControls>
    > = {},
) {
    const props = {
        currentTime: 65,
        duration: 130,
        isPlaying: false,
        onCyclePlaybackSpeed: vi.fn(),
        onSeekBySeconds: vi.fn(),
        onSeekToPercent: vi.fn(),
        onToggleMute: vi.fn(),
        onTogglePlayPause: vi.fn(),
        onVolumeChange: vi.fn(),
        onVolumeOpenChange: vi.fn(),
        playbackDisabled: false,
        playbackSpeedLabel: "1.0×",
        progress: 50,
        volume: 75,
        volumePopoverOpen: false,
        ...overrides,
    };
    const tree = DashboardRecordingPlayerControls(props);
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

        for (const [control, seconds] of [
            ["dashboard-player-back", -5],
            ["dashboard-player-forward", 5],
        ] as const) {
            const button = find("data-control", control);
            expect(button.disabled).toBe(false);
            (button.onClick as () => void)();
            expect(props.onSeekBySeconds).toHaveBeenLastCalledWith(seconds);
        }
        expect(props.onSeekBySeconds).toHaveBeenCalledTimes(2);
    });

    it("moves the seek position with the keyboard and leaves other keys alone", () => {
        const { find, props } = renderControls();
        const press = find("data-control", "dashboard-player-seek")
            .onKeyDown as (event: {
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

    it("shows real times with audio and dashes without it", () => {
        const ready = renderControls();
        expect(
            ready.find("data-part", "dashboard-player-current-time").children,
        ).toBe("1:05");
        expect(
            ready.find("data-part", "dashboard-player-duration").children,
        ).toBe("2:10");

        const { find } = renderControls({ playbackDisabled: true });
        for (const part of ["current-time", "duration"]) {
            expect(find("data-part", `dashboard-player-${part}`).children).toBe(
                "—",
            );
        }
        for (const control of ["back", "play", "forward", "speed", "volume"]) {
            expect(
                find("data-control", `dashboard-player-${control}`).disabled,
            ).toBe(true);
        }
        const seek = find("data-control", "dashboard-player-seek");
        expect(seek.disabled).toBe(true);
        expect(seek.tabIndex).toBe(-1);
    });
});

const ROOT = process.cwd();

function read(relativePath: string) {
    return readFileSync(path.join(ROOT, relativePath), "utf8");
}

describe("dashboard recording player controls regression", () => {
    const controls = read(
        "src/features/dashboard/components/dashboard-recording-player-controls.tsx",
    );
    const primitives = read(
        "src/features/recordings/components/player-primitives.tsx",
    );

    it("uses shared player names and semantic data attributes", () => {
        const migratedSources = `${controls}\n${primitives}`;

        expect(migratedSources).not.toMatch(
            /data-sot|SotPlayer|formatSot|sotPlayer|SOT_/,
        );
        expect(primitives).toContain("export function formatPlayerTime");
        expect(primitives).toContain("export function playerVolumeLevel");
        expect(controls).toContain("formatPlayerTime(currentTime)");
        expect(controls).toContain("playerVolumeLevel(volume)");
        expect(controls).toContain("data-state={playerControlsState}");
        expect(controls).toContain('data-control="dashboard-player-seek"');
    });

    it("keeps the playable controls and disabled keyboard semantics connected", () => {
        for (const source of [
            "onClick={() => onSeekBySeconds(-5)}",
            "onClick={onTogglePlayPause}",
            "onClick={() => onSeekBySeconds(5)}",
            "onClick={onCyclePlaybackSpeed}",
            "onClick={onToggleMute}",
            "onVolumeChange(nextValue[0] ?? volume)",
            "disabled={playbackDisabled}",
            "tabIndex={disabled ? -1 : 0}",
        ]) {
            expect(controls).toContain(source);
        }

        for (const key of ["ArrowLeft", "ArrowRight", "Home", "End"]) {
            expect(controls).toContain(`event.key === "${key}"`);
        }
    });
});
