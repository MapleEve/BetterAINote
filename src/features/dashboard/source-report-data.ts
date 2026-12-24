import type {
    SourceReportSubState,
    SourceReportTone,
} from "@/components/business/source-report";
import { providerLabel } from "@/features/dashboard/source-filter-state";
import type { Translator } from "@/features/dashboard/translator";
import type { SourceRepullSnapshot } from "@/features/source-report/use-source-repull";
import { formatRecordingDuration } from "@/lib/format-date";
import type { UiLanguage } from "@/lib/i18n";
import type { Recording } from "@/types/recording";

export type SourceReportViewState = "idle" | "loading" | "loaded" | "error";
export type SourceReportCopyState = "ready" | "missing" | "loading" | "error";
export type SourceReportSegmentData = {
    speaker?: string | null;
    startMs?: number | null;
    endMs?: number | null;
    text?: string | null;
};
export type SourceActionAvailability = {
    available?: boolean;
    reason?: string | null;
};
export type SourceOpenAction = SourceActionAvailability & {
    url?: string | null;
};
export type SourceReportData = {
    sourceProvider?: string;
    filename?: string;
    transcriptReady?: boolean | string;
    summaryReady?: boolean | string;
    transcript?: {
        text?: string | null;
        segmentCount?: number | null;
        segments?: SourceReportSegmentData[];
    } | null;
    summaryMarkdown?: string | null;
    detail?: Record<string, unknown> | null;
    sourceActions?: {
        openSource?: SourceOpenAction | null;
        repullSource?: SourceActionAvailability | null;
    } | null;
    repull?: SourceRepullSnapshot | null;
    sourceUpdatedAt?: string | null;
};
export type SourceReportSnapshot = {
    recordingId: string | null;
    state: SourceReportViewState;
    data: SourceReportData | null;
    error: string;
};

export function sourceOpenLabel(
    provider: string | null | undefined,
    language: UiLanguage,
    t: Translator,
) {
    if (!provider) {
        return t("sourceReport.openSource");
    }

    const label = providerLabel(provider, language);
    return t("sourceReport.openInProvider", { provider: label });
}

export function sourceReportDetailText(
    detail: Record<string, unknown> | null | undefined,
    keys: string[],
) {
    for (const key of keys) {
        const value = detail?.[key];
        if (typeof value === "string" && value.trim()) {
            return value.trim();
        }
        if (typeof value === "number" && Number.isFinite(value)) {
            return String(value);
        }
    }
    return null;
}

export function sourceReportSummaryLines(markdown: string) {
    return markdown
        .split(/\r?\n/)
        .map((line) =>
            line
                .trim()
                .replace(/^#{1,6}\s+/, "")
                .replace(/^[-*]\s+/, ""),
        )
        .filter(Boolean);
}

export function formatSourceReportDate(value: string | null | undefined) {
    if (!value) return "--";
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return value;
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")} ${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
}

export function formatSourceTimestamp(valueMs: number | null | undefined) {
    if (valueMs == null || !Number.isFinite(valueMs)) {
        return null;
    }

    const totalSeconds = Math.max(0, Math.floor(valueMs / 1000));
    const hours = Math.floor(totalSeconds / 3600);
    const minutes = Math.floor((totalSeconds % 3600) / 60);
    const seconds = totalSeconds % 60;

    if (hours > 0) {
        return `${hours}:${minutes.toString().padStart(2, "0")}:${seconds
            .toString()
            .padStart(2, "0")}`;
    }

    return `${minutes}:${seconds.toString().padStart(2, "0")}`;
}

export function formatSourceReportTimestamp(
    valueMs: number | null | undefined,
) {
    const timestamp = formatSourceTimestamp(valueMs);
    if (!timestamp) return null;
    const parts = timestamp.split(":");
    if (parts.length === 2) {
        return `${parts[0].padStart(2, "0")}:${parts[1]}`;
    }
    return timestamp;
}

export function buildSourceTranscriptCopyText(report: SourceReportData | null) {
    const transcript = report?.transcript;
    if (!transcript) {
        return "";
    }

    const segments = transcript.segments ?? [];
    if (segments.length === 0) {
        return transcript.text ?? "";
    }

    return segments
        .map((segment) => {
            const start = formatSourceTimestamp(segment.startMs);
            const end = formatSourceTimestamp(segment.endMs);
            const timeRange =
                start && end ? `${start} - ${end}` : (start ?? end);
            const heading = [timeRange, segment.speaker]
                .filter(Boolean)
                .join(" · ");
            const body = segment.text ?? "";
            return heading ? `${heading}\n${body}`.trim() : body;
        })
        .filter((segment) => segment.trim())
        .join("\n\n");
}

export function getSourceReportSubState(
    transcriptAvailable: boolean,
    reportAvailable: boolean,
): SourceReportSubState {
    if (transcriptAvailable && reportAvailable) return "complete";
    if (!transcriptAvailable && !reportAvailable) return "both-missing";
    if (!transcriptAvailable) return "transcript-missing";
    return "summary-missing";
}

export type SourceReportReadinessState =
    | "ready"
    | "failed"
    | "generating"
    | "missing"
    | "unknown";

export function sourceReportReadinessState(
    readiness: boolean | string | null | undefined,
    hasReadableContent: boolean,
): SourceReportReadinessState {
    if (readiness === true || hasReadableContent) {
        return "ready";
    }
    if (readiness === false || readiness == null) {
        return "missing";
    }

    const normalized = readiness.trim().toLowerCase();
    if (
        /^(?:ready|completed|complete|succeeded|success|已就绪|已生成)$/.test(
            normalized,
        )
    ) {
        return "ready";
    }
    if (/^(?:failed|failure|error|失败)$/.test(normalized)) {
        return "failed";
    }
    if (
        /^(?:pending|queued|running|processing|generating|生成中|处理中|待处理)$/.test(
            normalized,
        )
    ) {
        return "generating";
    }
    if (
        /^(?:missing|none|unavailable|not[-_ ]?generated|未生成|缺失)$/.test(
            normalized,
        )
    ) {
        return "missing";
    }
    return "unknown";
}

export function sourceReportReadinessLabel(
    state: SourceReportReadinessState,
    t: Translator,
) {
    switch (state) {
        case "ready":
            return t("sourceReport.generated");
        case "failed":
            return t("sourceReport.failed");
        case "generating":
            return t("sourceReport.generating");
        case "missing":
            return t("sourceReport.notGenerated");
        case "unknown":
            return t("sourceReport.unknown");
    }
}

export function sourceReportReadinessTone(
    state: SourceReportReadinessState,
): SourceReportTone {
    if (state === "ready") return "ok";
    if (state === "failed") return "err";
    if (state === "generating" || state === "missing") return "warn";
    return "neu";
}

export type SourceReportSyncState =
    | "synced"
    | "syncing"
    | "pending"
    | "failed"
    | "unknown";

export function sourceReportSyncState(
    detail: Record<string, unknown> | null | undefined,
): SourceReportSyncState {
    const rawState = sourceReportDetailText(detail, [
        "status",
        "syncStatus",
        "sourceStatus",
    ]);
    if (!rawState) return "synced";
    const normalized = rawState.trim().toLowerCase();
    if (
        /^(?:synced|ready|completed|complete|success|succeeded)$/.test(
            normalized,
        )
    ) {
        return "synced";
    }
    if (/^(?:syncing|running|processing|updating)$/.test(normalized)) {
        return "syncing";
    }
    if (/^(?:pending|queued|waiting)$/.test(normalized)) {
        return "pending";
    }
    if (/^(?:failed|failure|error)$/.test(normalized)) {
        return "failed";
    }
    return "unknown";
}

export function sourceReportSyncLabel(
    state: SourceReportSyncState,
    t: Translator,
) {
    switch (state) {
        case "synced":
            return t("sourceReport.synced");
        case "syncing":
            return t("sourceReport.syncing");
        case "pending":
            return t("sourceReport.syncPending");
        case "failed":
            return t("sourceReport.syncFailed");
        case "unknown":
            return t("sourceReport.unknown");
    }
}

export function sourceReportSyncTone(
    state: SourceReportSyncState,
): SourceReportTone {
    if (state === "synced") return "ok";
    if (state === "failed") return "err";
    if (state === "syncing" || state === "pending") return "warn";
    return "neu";
}

export function getSourceCopyState(
    sourceState: SourceReportViewState,
    available: boolean,
): SourceReportCopyState {
    if (sourceState === "error") return "error";
    if (sourceState === "loaded") {
        return available ? "ready" : "missing";
    }
    return "loading";
}

/**
 * Everything the source tab shows and copies, from the report of the open
 * recording. `state` is "idle" and `data` null until one has been read.
 */
export function buildSourceReportView({
    state,
    data,
    recording,
    language,
    t,
}: {
    state: SourceReportViewState;
    data: SourceReportData | null;
    recording: Recording | null;
    language: UiLanguage;
    t: Translator;
}) {
    const transcriptCopyText = buildSourceTranscriptCopyText(data);
    const transcriptAvailable = Boolean(transcriptCopyText.trim());
    const summaryText = data?.summaryMarkdown?.trim() ?? "";
    const summaryAvailable =
        Boolean(summaryText) || data?.summaryReady === true;
    const transcriptStatus = sourceReportReadinessState(
        data?.transcriptReady,
        transcriptAvailable,
    );
    const summaryStatus = sourceReportReadinessState(
        data?.summaryReady,
        summaryAvailable,
    );
    const transcriptStatusLabel = sourceReportReadinessLabel(
        transcriptStatus,
        t,
    );
    const summaryStatusLabel = sourceReportReadinessLabel(summaryStatus, t);

    const openSource = data?.sourceActions?.openSource;
    const openUrl =
        openSource?.available && openSource.url ? openSource.url : null;
    const repullAvailable = Boolean(
        data?.sourceActions?.repullSource?.available,
    );

    const provider = data?.sourceProvider ?? recording?.sourceProvider;
    const metadata = data?.detail ?? null;
    const providerName =
        sourceReportDetailText(metadata, [
            "providerName",
            "sourceName",
            "sourceProviderName",
        ]) ?? (provider ? providerLabel(provider, language) : "--");
    const providerSentenceName =
        sourceReportDetailText(metadata, [
            "providerSentenceName",
            "sourceSentenceName",
        ]) ?? providerName.replace(/\s+/g, "");
    const title =
        sourceReportDetailText(metadata, ["sourceTitle", "title"]) ??
        data?.filename ??
        recording?.filename ??
        "--";
    const recordedAt =
        sourceReportDetailText(metadata, [
            "recordedAt",
            "startTime",
            "createdAt",
        ]) ?? recording?.startTime;
    const updatedAt =
        sourceReportDetailText(metadata, [
            "updatedAt",
            "syncedAt",
            "modifiedAt",
        ]) ??
        data?.sourceUpdatedAt ??
        recordedAt;
    const reportLanguage =
        sourceReportDetailText(metadata, ["language", "locale", "lang"]) ??
        t("sourceReport.defaultLanguage");
    const readable =
        sourceReportDetailText(metadata, [
            "readableContent",
            "assets",
            "availableContent",
        ]) ?? t("sourceReport.defaultReadableContent");
    const syncStatus = sourceReportSyncState(metadata);
    const syncStatusLabel = sourceReportSyncLabel(syncStatus, t);

    const rawSegments = data?.transcript?.segments ?? [];
    const transcriptText = data?.transcript?.text?.trim() ?? "";
    const displaySegments: SourceReportSegmentData[] =
        rawSegments.length > 0
            ? rawSegments
            : transcriptText
              ? [
                    {
                        speaker: providerName,
                        startMs: null,
                        endMs: null,
                        text: transcriptText,
                    },
                ]
              : [];
    const segmentCount =
        data?.transcript?.segmentCount ?? displaySegments.length;

    const copyField = (label: string, value: string | number) =>
        `${label}${t("sourceReport.copyFieldSeparator")}${value}`;
    const copyText = data
        ? [
              copyField(t("recording.source"), providerName),
              copyField(
                  t("sourceReport.transcriptStatus"),
                  transcriptStatusLabel,
              ),
              copyField(t("sourceReport.summaryStatus"), summaryStatusLabel),
              copyField(t("sourceReport.segmentCount"), segmentCount),
              "",
              t("sourceReport.sourceInformation"),
              copyField(t("recording.source"), providerName),
              copyField(t("sourceReport.status"), syncStatusLabel),
              copyField(
                  t("sourceReport.recordedAt"),
                  formatSourceReportDate(recordedAt),
              ),
              copyField(
                  t("sourceReport.updatedAt"),
                  formatSourceReportDate(updatedAt),
              ),
              copyField(t("sourceReport.readableContent"), readable),
              copyField(t("sourceReport.sourceTitle"), title),
              copyField(t("sourceReport.language"), reportLanguage),
              copyField(
                  t("sourceReport.duration"),
                  recording
                      ? formatRecordingDuration(recording.duration)
                      : "--",
              ),
              summaryText ? "" : null,
              summaryText || null,
          ]
              .filter((line): line is string => line !== null)
              .join("\n")
              .trim()
        : "";

    return {
        copyState: getSourceCopyState(state, Boolean(copyText.trim())),
        copyText,
        metadata: {
            language: reportLanguage,
            readable,
            recordedAt: formatSourceReportDate(recordedAt),
            title,
            updatedAt: formatSourceReportDate(updatedAt),
        },
        openLabel: sourceOpenLabel(provider, language, t),
        openUrl,
        provider: {
            key: provider ?? "",
            name: providerName,
            sentenceName: providerSentenceName,
        },
        repullAvailable,
        segmentCount,
        segments: displaySegments.map((segment, index) => ({
            id: [recording?.id, segment.startMs, segment.endMs, index].join(
                ":",
            ),
            speaker:
                segment.speaker ||
                t("transcriptionPanel.fallbackSpeaker", { index: index + 1 }),
            text: segment.text ?? "",
            time:
                [
                    formatSourceReportTimestamp(segment.startMs),
                    formatSourceReportTimestamp(segment.endMs),
                ]
                    .filter(Boolean)
                    .join(" – ") || "--",
        })),
        state: visualStateOf(state === "loaded" && !data ? "idle" : state),
        subState: getSourceReportSubState(
            transcriptAvailable,
            summaryAvailable,
        ),
        summaryAvailable,
        summaryLines: sourceReportSummaryLines(summaryText),
        summaryStatus: {
            label: summaryStatusLabel,
            tone: sourceReportReadinessTone(summaryStatus),
        },
        syncStatus: {
            label: syncStatusLabel,
            tone: sourceReportSyncTone(syncStatus),
        },
        transcriptAvailable,
        transcriptCopyState: getSourceCopyState(state, transcriptAvailable),
        transcriptCopyText,
        transcriptStatus: {
            label: transcriptStatusLabel,
            tone: sourceReportReadinessTone(transcriptStatus),
        },
    };
}

function visualStateOf(
    state: SourceReportViewState,
): Exclude<SourceReportViewState, "idle"> | "empty" {
    return state === "idle" ? "empty" : state;
}

export type SourceReportViewModel = ReturnType<typeof buildSourceReportView>;
