"use client";

import {
    ArrowLeft,
    Check,
    CircleAlert,
    UserRoundPlus,
    VolumeX,
    X,
} from "lucide-react";
import {
    type ReactNode,
    useCallback,
    useEffect,
    useRef,
    useState,
} from "react";
import { toast } from "sonner";
import { useLanguage } from "@/components/language-provider";
import { Button } from "@/components/ui/button";
import {
    Empty,
    EmptyContent,
    EmptyDescription,
    EmptyHeader,
    EmptyMedia,
    EmptyTitle,
} from "@/components/ui/empty";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import {
    Popover,
    PopoverContent,
    PopoverTrigger,
} from "@/components/ui/popover";
import {
    SpeakerRawRow,
    SpeakerRow,
    VoiceprintBadge,
} from "@/features/recordings/components/speaker-row";
import { SpeakerReviewSkeleton } from "@/features/recordings/components/transcription-skeletons";
import {
    type SpeakerSaveRequest,
    useSpeakerReview,
} from "@/hooks/use-speaker-review";
import {
    findMergeCandidates,
    findProfileByName,
    formatSpeakerDuration,
    getSpeakerShare,
    groupSpeakers,
    type SpeakerGroup,
    type SpeakerMergeCandidate,
    type SpeakerReviewProfile,
    type SpeakerReviewSpeaker,
} from "@/services/speaker-review";

type SpeakerView =
    | { kind: "rows" }
    | { kind: "raw-review"; textOnly: boolean }
    | { kind: "create-profile"; groupId: string };

export interface SpeakerLabelEditorProps {
    recordingId: string;
    /** Reloads the speakers when it changes, e.g. after a retranscription. */
    refreshKey?: string | null;
    /** Called with the recording the change was saved to. */
    onSpeakersChanged?: (
        recordingId: string,
        speakerMap: Record<string, string>,
    ) => void;
}

/** Speakers of a recording: rename, link, merge, unlink and review. */
export function SpeakerLabelEditor(props: SpeakerLabelEditorProps) {
    // A new recording gets a new panel: drafts, dialogs and pending replies of
    // the previous one stay behind.
    return <SpeakerPanel key={props.recordingId} {...props} />;
}

function useSamplePlayback(recordingId: string) {
    const { t } = useLanguage();
    const audioRef = useRef<HTMLAudioElement | null>(null);
    const [playingLabel, setPlayingLabel] = useState<string | null>(null);

    const stop = useCallback(() => {
        const audio = audioRef.current;
        audioRef.current = null;
        if (audio) {
            audio.onloadedmetadata = null;
            audio.ontimeupdate = null;
            audio.onended = null;
            audio.onerror = null;
            audio.pause();
        }
        setPlayingLabel(null);
    }, []);

    useEffect(() => stop, [stop]);

    const toggle = useCallback(
        (speaker: SpeakerReviewSpeaker) => {
            const wasPlaying = playingLabel === speaker.rawLabel;
            stop();
            const sample = speaker.sampleSegments.find(
                (segment) => segment.startMs != null && segment.endMs != null,
            );
            if (wasPlaying || sample?.startMs == null || sample.endMs == null) {
                return;
            }

            const startSeconds = sample.startMs / 1000;
            const endSeconds = sample.endMs / 1000;
            const audio = new Audio(`/api/recordings/${recordingId}/audio`);
            const fail = () => {
                if (audioRef.current !== audio) return;
                stop();
                toast.error(t("speakerReview.failedToPlaySample"));
            };
            audioRef.current = audio;
            setPlayingLabel(speaker.rawLabel);
            audio.onloadedmetadata = () => {
                audio.currentTime = startSeconds;
                void audio.play().catch(fail);
            };
            audio.ontimeupdate = () => {
                if (audio.currentTime >= endSeconds) stop();
            };
            audio.onended = stop;
            audio.onerror = fail;
        },
        [playingLabel, recordingId, stop, t],
    );

    return { playingLabel, toggle, stop };
}

function SpeakerPanel({
    recordingId,
    refreshKey,
    onSpeakersChanged,
}: SpeakerLabelEditorProps) {
    const { t } = useLanguage();
    const {
        status,
        review,
        saving,
        failed,
        voiceprintUnavailable,
        manualMode,
        retryLoad,
        save,
        switchToManualMode,
        dismissServiceError,
        dismissFailure,
    } = useSpeakerReview({ recordingId, refreshKey, onSpeakersChanged });
    const [view, setView] = useState<SpeakerView>({ kind: "rows" });
    const [editingId, setEditingId] = useState<string | null>(null);
    const playback = useSamplePlayback(recordingId);
    const showRows = () => {
        playback.stop();
        setView({ kind: "rows" });
    };
    const backToRows = (
        <Button
            type="button"
            variant="ghost"
            size="sm"
            data-control="speaker-view-back"
            onClick={showRows}
        >
            <ArrowLeft aria-hidden="true" />
            {t("speakerReview.back")}
        </Button>
    );

    if (status === "loading") {
        return (
            <PanelShell
                state="loading"
                title={t("speakerReview.loading")}
                hint={t("speakerReview.loadingHint")}
            >
                <SpeakerReviewSkeleton />
            </PanelShell>
        );
    }

    if (status === "error" || !review) {
        return (
            <PanelShell state="error" title={t("speakerReview.reviewFailed")}>
                <StateBlock
                    tone="danger"
                    icon={<CircleAlert />}
                    title={t("speakerReview.failedToLoadSpeakers")}
                    description={t("speakerReview.failedToLoadSpeakersHint")}
                >
                    <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        data-control="speaker-load-retry"
                        onClick={retryLoad}
                    >
                        {t("common.retry")}
                    </Button>
                </StateBlock>
            </PanelShell>
        );
    }

    if (voiceprintUnavailable && failed) {
        return (
            <PanelShell
                state="service-error"
                title={t("speakerReview.reviewFailed")}
                hint={t("speakerReview.serviceUnavailable")}
                actions={
                    <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        data-control="speaker-view-back"
                        disabled={Boolean(saving)}
                        onClick={dismissServiceError}
                    >
                        <ArrowLeft aria-hidden="true" />
                        {t("speakerReview.back")}
                    </Button>
                }
            >
                <StateBlock
                    tone="danger"
                    icon={<CircleAlert />}
                    title={t("speakerReview.serviceUnavailable")}
                    description={t("speakerReview.serviceUnavailableHint")}
                >
                    <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        data-control="speaker-service-retry"
                        onClick={() => void save(failed)}
                    >
                        {t("common.retry")}
                    </Button>
                    <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        data-control="speaker-manual-mode"
                        onClick={() => void switchToManualMode()}
                    >
                        {t("speakerReview.manualMode")}
                    </Button>
                </StateBlock>
            </PanelShell>
        );
    }

    const { speakers, profiles } = review;
    const canEnrollVoiceprint = review.canEnrollVoiceprint && !manualMode;
    const groups = groupSpeakers(speakers);
    const submit = (request: SpeakerSaveRequest) => {
        setEditingId(null);
        void save(request);
    };

    if (groups.length === 0) {
        return (
            <PanelShell state="empty">
                <Empty variant="compact">
                    <EmptyHeader>
                        <EmptyTitle variant="compact">
                            {t("speakerReview.noDetectedSpeakers")}
                        </EmptyTitle>
                    </EmptyHeader>
                </Empty>
            </PanelShell>
        );
    }

    if (view.kind === "raw-review") {
        if (
            !view.textOnly &&
            speakers.every((speaker) => !speaker.hasPlayableSample)
        ) {
            return (
                <PanelShell
                    state="no-sample"
                    title={t("speakerReview.noSampleTitle")}
                    hint={t("speakerReview.noSampleHint")}
                    actions={backToRows}
                >
                    <StateBlock
                        icon={<VolumeX />}
                        title={t("speakerReview.noSampleMessage")}
                        description={t("speakerReview.noSampleDescription")}
                    >
                        <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            disabled
                        >
                            {t("speakerReview.playSample")}
                        </Button>
                        <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            data-control="speaker-review-text"
                            onClick={() =>
                                setView({ kind: "raw-review", textOnly: true })
                            }
                        >
                            {t("speakerReview.reviewByText")}
                        </Button>
                    </StateBlock>
                </PanelShell>
            );
        }

        return (
            <PanelShell
                state="raw-review"
                title={t("speakerReview.rawReview")}
                hint={t("speakerReview.rawReviewHint")}
                actions={backToRows}
            >
                <SpeakerList>
                    {speakers.map((speaker) => (
                        <SpeakerRawRow
                            key={speaker.rawLabel}
                            speaker={speaker}
                            name={
                                speaker.matchedProfileName ??
                                speaker.transcriptName ??
                                speaker.rawLabel
                            }
                            share={getSpeakerShare([speaker], speakers)}
                            busy={Boolean(saving)}
                            saving={
                                saving?.groupId === `raw:${speaker.rawLabel}`
                            }
                            isPlaying={
                                playback.playingLabel === speaker.rawLabel
                            }
                            onPlay={() => playback.toggle(speaker)}
                            onRestore={() =>
                                void save({
                                    groupId: `raw:${speaker.rawLabel}`,
                                    name: speaker.rawLabel,
                                    update: {
                                        rawLabels: [speaker.rawLabel],
                                        profileId: null,
                                    },
                                })
                            }
                        />
                    ))}
                </SpeakerList>
            </PanelShell>
        );
    }

    const createGroup =
        view.kind === "create-profile"
            ? groups.find((group) => group.id === view.groupId)
            : undefined;
    if (createGroup) {
        return (
            <PanelShell
                state="create-profile"
                title={t("speakerReview.createProfile")}
                hint={t("speakerReview.createProfileHint")}
                actions={backToRows}
            >
                <CreateProfileForm
                    group={createGroup}
                    profiles={profiles}
                    canEnrollVoiceprint={canEnrollVoiceprint}
                    onCancel={showRows}
                    onSave={(request) => {
                        showRows();
                        submit(request);
                    }}
                />
            </PanelShell>
        );
    }

    const showVoiceprints = groups.some(
        (group) => group.profileId && !group.hasVoiceprint,
    );
    return (
        <PanelShell
            state="ready"
            title={t("speakerReview.summary", {
                speakers: groups.length,
                segments: groups.reduce(
                    (total, group) => total + group.segmentCount,
                    0,
                ),
            })}
            actions={
                <>
                    <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        data-control="speaker-raw-review"
                        onClick={() => {
                            setEditingId(null);
                            setView({ kind: "raw-review", textOnly: false });
                        }}
                    >
                        {t("speakerReview.rawReview")}
                    </Button>
                    <MergeSimilar
                        candidates={findMergeCandidates(groups, profiles)}
                        busy={Boolean(saving)}
                        onMerge={(candidate) =>
                            submit({
                                groupId: candidate.source.id,
                                name: candidate.name,
                                update: candidate.update,
                            })
                        }
                    />
                </>
            }
        >
            <SpeakerList>
                {groups.map((group) => (
                    <SpeakerRow
                        key={group.id}
                        group={group}
                        profiles={profiles}
                        canEnrollVoiceprint={canEnrollVoiceprint}
                        showVoiceprints={showVoiceprints}
                        saving={saving}
                        failed={failed}
                        editing={editingId === group.id}
                        onEdit={() => {
                            dismissFailure();
                            setEditingId(group.id);
                        }}
                        onCloseEdit={() => setEditingId(null)}
                        onSave={submit}
                        onCreateProfile={() => {
                            dismissFailure();
                            setEditingId(null);
                            setView({
                                kind: "create-profile",
                                groupId: group.id,
                            });
                        }}
                    />
                ))}
            </SpeakerList>
        </PanelShell>
    );
}

function PanelShell({
    state,
    title,
    hint,
    actions,
    children,
}: {
    state: string;
    title?: string;
    hint?: string;
    actions?: ReactNode;
    children: ReactNode;
}) {
    const { t } = useLanguage();
    return (
        <section
            aria-label={t("speakerReview.title")}
            aria-busy={state === "loading"}
            className="flex flex-col gap-2 p-3"
            data-panel="speaker-review"
            data-state={state}
        >
            {title ? (
                <header className="flex min-h-8 flex-wrap items-center gap-2.5 px-1">
                    <h3 className="m-0 min-w-40 flex-1 text-sm font-semibold text-foreground">
                        {title}
                        {hint ? (
                            <span className="font-medium text-muted-foreground">
                                {" · "}
                                {hint}
                            </span>
                        ) : null}
                    </h3>
                    {actions ? (
                        <div className="flex flex-wrap items-center gap-1.5">
                            {actions}
                        </div>
                    ) : null}
                </header>
            ) : null}
            {children}
        </section>
    );
}

function SpeakerList({ children }: { children: ReactNode }) {
    return (
        <ul
            className="m-0 flex list-none flex-col gap-1.5 p-0"
            data-list="speaker-rows"
        >
            {children}
        </ul>
    );
}

function StateBlock({
    tone = "default",
    icon,
    title,
    description,
    children,
}: {
    tone?: "default" | "danger";
    icon: ReactNode;
    title: string;
    description: string;
    children: ReactNode;
}) {
    return (
        <Empty
            variant="compact"
            className="border border-solid bg-card"
            role={tone === "danger" ? "alert" : undefined}
        >
            <EmptyHeader>
                <EmptyMedia
                    variant="icon"
                    aria-hidden="true"
                    className={
                        tone === "danger"
                            ? "bg-destructive/10 text-destructive"
                            : undefined
                    }
                >
                    {icon}
                </EmptyMedia>
                <EmptyTitle variant="compact">{title}</EmptyTitle>
                <EmptyDescription variant="compact">
                    {description}
                </EmptyDescription>
            </EmptyHeader>
            <EmptyContent className="flex-row flex-wrap justify-center gap-2">
                {children}
            </EmptyContent>
        </Empty>
    );
}

function MergeSimilar({
    candidates,
    busy,
    onMerge,
}: {
    candidates: SpeakerMergeCandidate[];
    busy: boolean;
    onMerge: (candidate: SpeakerMergeCandidate) => void;
}) {
    const { t } = useLanguage();
    const [open, setOpen] = useState(false);

    return (
        <Popover open={open} onOpenChange={setOpen}>
            <PopoverTrigger asChild>
                <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    data-control="speaker-merge"
                >
                    {t("speakerReview.merge")}
                </Button>
            </PopoverTrigger>
            <PopoverContent
                align="end"
                className="w-80 max-w-[calc(100vw-2rem)] p-0"
                aria-label={t("speakerReview.mergeTitle")}
                data-panel="speaker-merge"
            >
                <header className="flex items-center justify-between gap-2 border-b px-3 py-2">
                    <h4 className="m-0 text-xs font-semibold">
                        {t("speakerReview.mergeTitle")}
                    </h4>
                    <Button
                        type="button"
                        variant="ghost"
                        size="icon-xs"
                        aria-label={t("speakerReview.close")}
                        data-control="speaker-merge-close"
                        onClick={() => setOpen(false)}
                    >
                        <X aria-hidden="true" />
                    </Button>
                </header>
                {candidates.length > 0 ? (
                    <ul className="m-0 max-h-70 list-none overflow-y-auto p-1.5">
                        {candidates.map((candidate) => (
                            <li
                                key={candidate.id}
                                className="flex items-center gap-2 rounded-md p-2 hover:bg-accent"
                                data-item="speaker-merge-candidate"
                            >
                                <div className="min-w-0 flex-1">
                                    <p className="m-0 text-xs font-semibold break-words">
                                        {t("speakerReview.mergePair", {
                                            source: candidate.source.name,
                                            target:
                                                candidate.target.name ===
                                                candidate.name
                                                    ? candidate.name
                                                    : `${candidate.target.name} · ${candidate.name}`,
                                        })}
                                    </p>
                                    <p className="m-0 font-mono text-xs text-muted-foreground">
                                        {t("speakerReview.mergeReason", {
                                            source: candidate.source
                                                .segmentCount,
                                            target: candidate.target
                                                .segmentCount,
                                        })}
                                    </p>
                                </div>
                                <Button
                                    type="button"
                                    size="sm"
                                    data-control="speaker-merge-confirm"
                                    disabled={busy}
                                    onClick={() => {
                                        setOpen(false);
                                        onMerge(candidate);
                                    }}
                                >
                                    {t("speakerReview.mergeConfirm")}
                                </Button>
                            </li>
                        ))}
                    </ul>
                ) : (
                    <Empty variant="compact" className="border-0">
                        <EmptyHeader variant="popover">
                            <EmptyMedia variant="subtleIcon">
                                <Check
                                    className="size-3.5"
                                    aria-hidden="true"
                                />
                            </EmptyMedia>
                            <EmptyTitle variant="compact">
                                {t("speakerReview.mergeEmptyTitle")}
                            </EmptyTitle>
                            <EmptyDescription variant="compact">
                                {t("speakerReview.mergeEmptyDescription")}
                            </EmptyDescription>
                        </EmptyHeader>
                    </Empty>
                )}
            </PopoverContent>
        </Popover>
    );
}

function CreateProfileForm({
    group,
    profiles,
    canEnrollVoiceprint,
    onCancel,
    onSave,
}: {
    group: SpeakerGroup;
    profiles: SpeakerReviewProfile[];
    canEnrollVoiceprint: boolean;
    onCancel: () => void;
    onSave: (request: SpeakerSaveRequest) => void;
}) {
    const { t } = useLanguage();
    const [draft, setDraft] = useState("");
    const name = draft.trim();
    const existing = name ? findProfileByName(profiles, name) : undefined;

    return (
        <form
            className="mx-auto flex w-full max-w-sm flex-col gap-3 py-4"
            data-panel="speaker-create-profile"
            onSubmit={(event) => {
                event.preventDefault();
                if (!name) return;
                onSave({
                    groupId: group.id,
                    name: existing?.displayName ?? name,
                    update: {
                        rawLabels: group.rawLabels,
                        ...(existing
                            ? { profileId: existing.id }
                            : { profileName: name }),
                    },
                });
            }}
        >
            <Field>
                <FieldLabel htmlFor="speaker-profile-name">
                    {t("speakerReview.createProfileName")}
                </FieldLabel>
                <Input
                    id="speaker-profile-name"
                    value={draft}
                    placeholder={t(
                        "speakerReview.createProfileNamePlaceholder",
                    )}
                    autoComplete="off"
                    autoFocus
                    data-control="speaker-profile-name"
                    onChange={(event) => setDraft(event.target.value)}
                />
            </Field>
            <div className="flex items-center justify-between gap-2 text-sm font-medium">
                {t("speakerReview.createProfileVoiceprint")}
                <VoiceprintBadge
                    ready={canEnrollVoiceprint}
                    label={
                        !canEnrollVoiceprint
                            ? t("speakerReview.voiceprintMissing")
                            : t("speakerReview.voiceprintCollected", {
                                  duration: formatSpeakerDuration(
                                      group.totalDurationMs ?? 0,
                                  ),
                              })
                    }
                />
            </div>
            <p className="m-0 font-mono text-xs text-muted-foreground">
                {t(
                    existing
                        ? "speakerReview.createProfileReuses"
                        : "speakerReview.createProfileLinks",
                    { count: group.segmentCount },
                )}
            </p>
            <div className="flex justify-end gap-2">
                <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={onCancel}
                >
                    {t("common.cancel")}
                </Button>
                <Button
                    type="submit"
                    size="sm"
                    disabled={!name}
                    data-control="speaker-profile-save"
                >
                    <UserRoundPlus aria-hidden="true" />
                    {t("speakerReview.saveProfile")}
                </Button>
            </div>
        </form>
    );
}
