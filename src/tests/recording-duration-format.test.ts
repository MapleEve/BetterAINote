import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { formatPlayerTime } from "@/features/recordings/components/player-primitives";
import { RecordingPlayer } from "@/features/recordings/components/recording-player";
import { formatRecordingDuration } from "@/lib/format-date";
import type { Recording } from "@/types/recording";

describe("recording durations", () => {
    it.each([
        [0, "00:00"],
        [900, "00:00"],
        [1_000, "00:01"],
        [8_400, "00:08"],
        [10_000, "00:10"],
        [10_001, "00:10"],
        [65_000, "01:05"],
        [3_723_000, "1:02:03"],
    ])("shows %i ms as %s", (durationMs, label) => {
        expect(formatRecordingDuration(durationMs)).toBe(label);
    });

    it("shows player time in seconds, also for very long audio", () => {
        expect(formatPlayerTime(8.4)).toBe("0:08");
        expect(formatPlayerTime(12_000)).toBe("200:00");
    });

    it("shows the stored length until the audio reports its own", () => {
        const recording: Recording = {
            id: "rec-1",
            filename: "Short note",
            duration: 8_000,
            startTime: "2026-05-01T00:00:00.000Z",
            filesize: 1,
            providerDeviceId: "device",
            upstreamDeleted: false,
            sourceProvider: "ticnote",
            sourceRecordingId: "source-1",
            hasAudio: true,
            audioUrl: "/api/recordings/rec-1/audio",
            tags: [],
        };
        const markup = renderToStaticMarkup(
            createElement(RecordingPlayer, { recording }),
        );
        expect(markup).toContain("0:08");
        expect(markup).not.toContain("133:20");
    });
});
