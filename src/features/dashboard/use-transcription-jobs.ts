"use client";

import {
    type Dispatch,
    type SetStateAction,
    useCallback,
    useEffect,
    useRef,
    useState,
} from "react";
import { toast } from "sonner";
import type { useConfirmDialog } from "@/components/ui/confirm-dialog";
import {
    DISMISSED_TRANSCRIPTION_RUNS_STORAGE_KEY,
    type DismissedTranscriptionRuns,
    dismissTranscriptionRun,
    isTranscriptionRunDismissed,
    parseDismissedTranscriptionRuns,
} from "@/features/dashboard/retranscription-dismissals";
import { useReplacedTranscript } from "@/features/dashboard/retranscription-runs";
import {
    dropRetxProgress,
    getRetxStateFromActiveJob,
    type RetxState,
    resolveRetxState,
} from "@/features/dashboard/retranscription-state";
import {
    areTranscriptionsEqual,
    mergeTranscriptionData,
    type TranscriptionData,
    type TranscriptionJobData,
} from "@/features/dashboard/transcript-data";
import type { Translator } from "@/features/dashboard/translator";
import {
    readBrowserStorage,
    writeBrowserStorage,
} from "@/lib/platform/browser-shell";
import {
    getRetranscriptionBannerCopy,
    isActiveTranscriptionJob,
} from "@/lib/transcription/job-display";
import {
    arePublicTranscriptionJobsEqual,
    type PublicTranscriptionJob,
} from "@/lib/transcription/job-state";
import {
    pollRecordingTranscription,
    queueRecordingTranscription,
} from "@/services/transcription";
import type { Recording } from "@/types/recording";

/**
 * Transcription runs as this page drives them: submitting one, following the
 * running ones, and what the banner of the open recording says.
 */
export function useTranscriptionJobs({
    recording,
    transcription,
    jobs,
    transcriptions,
    setJobs,
    setTranscriptions,
    hydrated,
    reloadQuietly,
    confirm,
    t,
}: {
    recording: Recording | null;
    transcription: TranscriptionData | undefined;
    jobs: Map<string, TranscriptionJobData>;
    transcriptions: Map<string, TranscriptionData>;
    setJobs: Dispatch<SetStateAction<Map<string, TranscriptionJobData>>>;
    setTranscriptions: Dispatch<SetStateAction<Map<string, TranscriptionData>>>;
    hydrated: boolean;
    reloadQuietly: () => void;
    confirm: ReturnType<typeof useConfirmDialog>;
    t: Translator;
}) {
    const [retxStates, setRetxStates] = useState<Map<string, RetxState>>(
        () => new Map(),
    );
    const [dismissedTranscriptionRuns, setDismissedTranscriptionRuns] =
        useState<DismissedTranscriptionRuns>({});
    // Recordings whose transcription finished while this page was open; they
    // surface as "transcription-resolved" Activity Center items.
    const [resolvedTranscriptionIds, setResolvedTranscriptionIds] = useState<
        ReadonlySet<string>
    >(() => new Set());
    const transcriptionOperationVersionRef = useRef(0);
    const transcriptionPollsRef = useRef(
        new Map<
            string,
            { controller: AbortController; operationVersion: number }
        >(),
    );
    const transcriptionRequestsRef = useRef(
        new Map<
            string,
            { controller: AbortController; operationVersion: number }
        >(),
    );
    const setRecordingRetxState = useCallback(
        (recordingId: string, state: RetxState) => {
            setRetxStates((current) => {
                if ((current.get(recordingId) ?? "idle") === state) {
                    return current;
                }
                const next = new Map(current);
                if (state === "idle") {
                    next.delete(recordingId);
                } else {
                    next.set(recordingId, state);
                }
                return next;
            });
        },
        [],
    );

    useEffect(
        () => () => {
            for (const request of transcriptionRequestsRef.current.values()) {
                request.controller.abort();
            }
            transcriptionRequestsRef.current.clear();
        },
        [],
    );

    useEffect(() => {
        setDismissedTranscriptionRuns(
            parseDismissedTranscriptionRuns(
                readBrowserStorage(DISMISSED_TRANSCRIPTION_RUNS_STORAGE_KEY),
            ),
        );
    }, []);

    const replacesTranscript = useReplacedTranscript(
        jobs,
        transcriptions,
        isActiveTranscriptionJob,
    );
    const activeTranscriptionRecordingIdsKey = Array.from(jobs)
        .filter(([, job]) => isActiveTranscriptionJob(job))
        .map(([recordingId]) => recordingId)
        .sort()
        .join("\n");

    useEffect(() => {
        const activeRecordingIds = activeTranscriptionRecordingIdsKey
            ? activeTranscriptionRecordingIdsKey.split("\n")
            : [];
        const activeRecordingIdSet = new Set(activeRecordingIds);

        for (const [recordingId, poll] of transcriptionPollsRef.current) {
            if (!activeRecordingIdSet.has(recordingId)) {
                poll.controller.abort();
                transcriptionPollsRef.current.delete(recordingId);
                // Nothing follows the run any more, for example after the list
                // moved on: its last progress must not stay on the recording.
                setRetxStates((current) =>
                    dropRetxProgress(current, recordingId),
                );
            }
        }

        for (const recordingId of activeRecordingIds) {
            if (transcriptionPollsRef.current.has(recordingId)) {
                continue;
            }

            const controller = new AbortController();
            const operationVersion =
                transcriptionOperationVersionRef.current + 1;
            transcriptionOperationVersionRef.current = operationVersion;
            transcriptionPollsRef.current.set(recordingId, {
                controller,
                operationVersion,
            });

            void pollRecordingTranscription(recordingId, {
                signal: controller.signal,
                onSnapshot: (snapshot) => {
                    const currentPoll =
                        transcriptionPollsRef.current.get(recordingId);
                    if (
                        controller.signal.aborted ||
                        currentPoll?.operationVersion !== operationVersion
                    ) {
                        return;
                    }

                    if (snapshot.transcript) {
                        setTranscriptions((previous) => {
                            const current = previous.get(recordingId);
                            const merged = mergeTranscriptionData(current, {
                                hasTranscript: Boolean(
                                    snapshot.transcript?.text.trim(),
                                ),
                                text: snapshot.transcript?.text ?? null,
                                language:
                                    snapshot.transcript?.detectedLanguage ??
                                    null,
                                speakerMap:
                                    snapshot.transcript?.speakerMap ?? null,
                                segments: snapshot.transcript?.segments ?? null,
                            });
                            if (areTranscriptionsEqual(current, merged)) {
                                return previous;
                            }
                            const next = new Map(previous);
                            next.set(recordingId, merged);
                            return next;
                        });
                    }

                    setJobs((previous) => {
                        const current = previous.get(recordingId);
                        if (!snapshot.job) {
                            if (!current) return previous;
                            const next = new Map(previous);
                            next.delete(recordingId);
                            return next;
                        }
                        if (
                            arePublicTranscriptionJobsEqual(
                                current as PublicTranscriptionJob | undefined,
                                snapshot.job,
                            )
                        ) {
                            return previous;
                        }
                        const next = new Map(previous);
                        next.set(recordingId, snapshot.job);
                        return next;
                    });

                    if (snapshot.state === "completed") {
                        // This poll only runs for active jobs, so reaching
                        // "completed" here means it finished during this visit.
                        setResolvedTranscriptionIds((ids) =>
                            ids.has(recordingId)
                                ? ids
                                : new Set(ids).add(recordingId),
                        );
                    }
                    setRecordingRetxState(
                        recordingId,
                        snapshot.state === "active"
                            ? (getRetxStateFromActiveJob(snapshot.job) ??
                                  "running")
                            : snapshot.state === "completed"
                              ? "completed"
                              : snapshot.state === "failed"
                                ? "failed"
                                : "idle",
                    );
                    if (snapshot.state === "completed") {
                        reloadQuietly();
                    }
                },
            })
                .catch(() => {
                    if (!controller.signal.aborted) {
                        // The status request failed, not the job: drop the
                        // stale snapshot instead of reporting a failed job, so
                        // a later submission can resubscribe.
                        setJobs((previous) => {
                            if (!previous.has(recordingId)) return previous;
                            const next = new Map(previous);
                            next.delete(recordingId);
                            return next;
                        });
                        setRecordingRetxState(recordingId, "idle");
                        toast.error(t("transcription.statusUnavailable"));
                    }
                })
                .finally(() => {
                    const currentPoll =
                        transcriptionPollsRef.current.get(recordingId);
                    if (currentPoll?.operationVersion === operationVersion) {
                        transcriptionPollsRef.current.delete(recordingId);
                    }
                });
        }
    }, [
        activeTranscriptionRecordingIdsKey,
        reloadQuietly,
        setRecordingRetxState,
        t,
        setJobs,
        setTranscriptions,
    ]);

    useEffect(() => {
        const polls = transcriptionPollsRef.current;
        return () => {
            for (const poll of polls.values()) {
                poll.controller.abort();
            }
            polls.clear();
        };
    }, []);

    /** Returns whether a transcription job is now queued or running. */
    async function runRecordingTranscription(
        recordingId: string,
    ): Promise<boolean> {
        transcriptionRequestsRef.current.get(recordingId)?.controller.abort();
        const controller = new AbortController();
        const operationVersion = transcriptionOperationVersionRef.current + 1;
        transcriptionOperationVersionRef.current = operationVersion;
        transcriptionRequestsRef.current.set(recordingId, {
            controller,
            operationVersion,
        });
        setRecordingRetxState(recordingId, "queued");

        try {
            const data = await queueRecordingTranscription(recordingId, {
                force: true,
                signal: controller.signal,
            });
            const currentRequest =
                transcriptionRequestsRef.current.get(recordingId);
            if (
                controller.signal.aborted ||
                currentRequest?.operationVersion !== operationVersion
            ) {
                return false;
            }

            if (data.transcript) {
                setTranscriptions((previous) => {
                    const current = previous.get(recordingId);
                    const merged = mergeTranscriptionData(current, {
                        hasTranscript: Boolean(data.transcript?.text.trim()),
                        text: data.transcript?.text ?? null,
                        language: data.transcript?.detectedLanguage ?? null,
                        speakerMap: data.transcript?.speakerMap ?? null,
                        segments: data.transcript?.segments ?? null,
                    });
                    if (areTranscriptionsEqual(current, merged)) {
                        return previous;
                    }
                    const next = new Map(previous);
                    next.set(recordingId, merged);
                    return next;
                });
                reloadQuietly();
            }

            const nextJob = data.job;
            if (nextJob) {
                setJobs((jobs) => {
                    if (
                        arePublicTranscriptionJobsEqual(
                            jobs.get(recordingId) as
                                | PublicTranscriptionJob
                                | undefined,
                            nextJob,
                        )
                    ) {
                        return jobs;
                    }
                    const next = new Map(jobs);
                    next.set(recordingId, nextJob);
                    return next;
                });
            }
            setRecordingRetxState(
                recordingId,
                getRetxStateFromActiveJob(data.job ?? undefined) ??
                    (data.transcript ? "completed" : "idle"),
            );
            if (data.queued) {
                toast.info(t("recordingDetail.retx.queuedToast"));
            } else if (
                !isActiveTranscriptionJob(data.job) &&
                !data.transcript
            ) {
                setRecordingRetxState(recordingId, "submit-failed");
                toast.error(t("recordingDetail.retx.submitFailed"));
            }
            return Boolean(data.queued || isActiveTranscriptionJob(data.job));
        } catch {
            const currentRequest =
                transcriptionRequestsRef.current.get(recordingId);
            if (
                !controller.signal.aborted &&
                currentRequest?.operationVersion === operationVersion
            ) {
                setRecordingRetxState(recordingId, "submit-failed");
                toast.error(t("recordingDetail.retx.submitFailed"));
            }
            return false;
        } finally {
            const currentRequest =
                transcriptionRequestsRef.current.get(recordingId);
            if (currentRequest?.operationVersion === operationVersion) {
                transcriptionRequestsRef.current.delete(recordingId);
            }
        }
    }

    function dismissRetranscriptionOutcome(recordingId: string) {
        const runs = dismissTranscriptionRun(
            dismissedTranscriptionRuns,
            recordingId,
            jobs.get(recordingId),
        );
        setDismissedTranscriptionRuns(runs);
        writeBrowserStorage(
            DISMISSED_TRANSCRIPTION_RUNS_STORAGE_KEY,
            JSON.stringify(runs),
        );
        setRecordingRetxState(recordingId, "idle");
    }

    async function retranscribe() {
        if (!recording) return;
        const recordingId = recording.id;
        if (!recording.audioUrl) {
            setRecordingRetxState(recordingId, "unavailable");
            toast.error(t("recordingDetail.retx.noAudio"));
            return;
        }
        const ok = await confirm({
            title: t("transcription.retranscribeConfirmTitle"),
            description: t("transcription.retranscribeConfirmDescription"),
            details: [
                t("transcription.retranscribeConfirmDetailSpeakers"),
                t("transcription.retranscribeConfirmDetailTitle"),
                t("transcription.retranscribeConfirmDetailSource"),
            ],
            confirmLabel: t("transcription.retranscribeConfirmLabel"),
            cancelLabel: t("common.cancel"),
        });
        if (!ok) return;
        await runRecordingTranscription(recordingId);
    }

    const selectedJob = recording ? jobs.get(recording.id) : undefined;
    // Dismissals are only known in the browser, so outcomes wait for them.
    const retxDismissed =
        !hydrated ||
        (recording
            ? isTranscriptionRunDismissed(
                  dismissedTranscriptionRuns,
                  recording.id,
                  selectedJob,
              )
            : false);
    const selectedExplicitRetxState = recording
        ? (retxStates.get(recording.id) ?? "idle")
        : "idle";
    const dashboardRetxState = resolveRetxState({
        explicit: selectedExplicitRetxState,
        hasRecording: Boolean(recording),
        hasAudio: Boolean(recording?.audioUrl),
        job: selectedJob,
        dismissed: retxDismissed,
    });
    const hasTranscriptNow = Boolean(transcription?.hasTranscript);
    const dashboardRetxCopy = getRetranscriptionBannerCopy(t, {
        failureReason:
            selectedExplicitRetxState === "submit-failed"
                ? "not-submitted"
                : selectedJob?.failureReason,
        // A first run saves its transcript before it reports success, so a
        // run goes by what there was when it started. A run first seen just
        // now is not noted yet; what there is now is what will be noted.
        hasTranscript:
            recording &&
            (dashboardRetxState === "running" ||
                dashboardRetxState === "completed")
                ? replacesTranscript(
                      recording.id,
                      selectedJob,
                      dashboardRetxState === "running" && hasTranscriptNow,
                  )
                : hasTranscriptNow,
        job: selectedJob,
        state: dashboardRetxState,
    });

    const markUnavailable = useCallback(
        (recordingId: string) =>
            setRecordingRetxState(recordingId, "unavailable"),
        [setRecordingRetxState],
    );

    return {
        state: dashboardRetxState,
        copy: dashboardRetxCopy,
        /** The job of the open recording, if it has one. */
        job: selectedJob,
        /** Recordings whose run finished while this page was open. */
        resolvedIds: resolvedTranscriptionIds,
        run: runRecordingTranscription,
        retranscribe,
        dismiss: dismissRetranscriptionOutcome,
        markUnavailable,
    };
}
