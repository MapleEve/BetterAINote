"use client";

import { CircleAlert, Play, Plus, Square } from "lucide-react";
import { type ComponentProps, type ReactNode, useState } from "react";
import { useLanguage } from "@/components/language-provider";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Progress } from "@/components/ui/progress";
import { Spinner } from "@/components/ui/spinner";
import type { SpeakerSaveRequest } from "@/hooks/use-speaker-review";
import { cn } from "@/lib/utils";
import {
    buildSuggestionLink,
    findProfileByName,
    formatSpeakerDuration,
    type SpeakerGroup,
    type SpeakerReviewProfile,
    type SpeakerReviewSpeaker,
    type SpeakerReviewUpdate,
} from "@/services/speaker-review";

export type SpeakerRowState =
    | "linked"
    | "voiceprint-missing"
    | "suggested"
    | "no-match"
    | "unlinked"
    | "editing"
    | "confirm-unlink"
    | "saving"
    | "error";

function getAvatarLabel(name: string) {
    const generic = name.trim().match(/^(?:speaker|说话人)[\s_-]*(\d+)$/i);
    return generic?.[1] ?? Array.from(name.trim())[0] ?? "?";
}

/** Quiet text action, as used throughout the speaker panel. */
export function GhostButton({
    className,
    ...props
}: Omit<ComponentProps<typeof Button>, "variant" | "size">) {
    return (
        <Button
            type="button"
            variant="ghost"
            size="sm"
            className={cn(
                "px-2.5 hover:bg-muted hover:text-foreground",
                className,
            )}
            {...props}
        />
    );
}

function RowShell({
    avatar,
    name,
    sub,
    tone = "default",
    children,
    footer,
    ...data
}: {
    avatar?: string;
    name: ReactNode;
    sub?: ReactNode;
    tone?: "default" | "warning" | "danger";
    children?: ReactNode;
    footer?: ReactNode;
} & { [key: `data-${string}`]: string | undefined }) {
    return (
        <li
            className="flex flex-col gap-2.5 rounded-md border border-border bg-card px-3 py-2.5"
            data-item="speaker-row"
            {...data}
        >
            <div className="flex flex-wrap items-center gap-2.5">
                {avatar ? (
                    <Avatar aria-hidden="true">
                        <AvatarFallback className="text-xs font-semibold">
                            {avatar}
                        </AvatarFallback>
                    </Avatar>
                ) : null}
                <div className="flex min-w-40 flex-1 flex-col gap-0.5">
                    {typeof name === "string" ? (
                        <span
                            className="truncate text-[13px] font-semibold text-foreground"
                            data-part="speaker-row-name"
                        >
                            {name}
                        </span>
                    ) : (
                        name
                    )}
                    {sub ? (
                        <div
                            className={cn(
                                "flex flex-wrap items-center gap-x-1.5 gap-y-1 font-mono text-[11.5px] tracking-[0.02em] text-muted-foreground",
                                tone === "warning" &&
                                    "text-signal-warning-strong",
                                tone === "danger" && "text-destructive",
                            )}
                            data-part="speaker-row-sub"
                        >
                            {sub}
                        </div>
                    ) : null}
                </div>
                {children ? (
                    // Wraps below the name as one group on narrow screens.
                    <div className="ml-auto flex max-w-full flex-wrap items-center justify-end gap-1.5 max-sm:w-full">
                        {children}
                    </div>
                ) : null}
            </div>
            {footer}
        </li>
    );
}

export function SpeakerShareBar({ share }: { share: number }) {
    const { t } = useLanguage();
    const label = t("speakerReview.share", { percent: share });
    return (
        <Progress
            value={share}
            max={100}
            aria-label={label}
            className="h-1 w-25 flex-none bg-muted max-sm:w-full"
            indicatorClassName="bg-primary"
            data-part="speaker-row-share"
            getValueLabel={() => label}
        />
    );
}

export function VoiceprintBadge({
    ready,
    label,
}: {
    ready: boolean;
    label: string;
}) {
    return (
        <Badge
            variant="outline"
            className={
                ready
                    ? "border-signal-success/30 text-signal-success"
                    : "border-signal-warning/30 text-signal-warning-strong"
            }
            data-part="speaker-voiceprint"
            data-state={ready ? "ready" : "missing"}
        >
            {label}
        </Badge>
    );
}

export function SpeakerRow({
    group,
    profiles,
    canEnrollVoiceprint,
    showVoiceprints,
    saving,
    failed,
    editing,
    onEdit,
    onCloseEdit,
    onSave,
    onCreateProfile,
}: {
    group: SpeakerGroup;
    profiles: SpeakerReviewProfile[];
    canEnrollVoiceprint: boolean;
    /** Another speaker lacks a voiceprint, so ready ones say so too. */
    showVoiceprints: boolean;
    saving: SpeakerSaveRequest | null;
    failed: SpeakerSaveRequest | null;
    editing: boolean;
    onEdit: () => void;
    onCloseEdit: () => void;
    onSave: (request: SpeakerSaveRequest) => void;
    onCreateProfile: () => void;
}) {
    const { t } = useLanguage();
    const [confirmingUnlink, setConfirmingUnlink] = useState(false);
    const busy = Boolean(saving);
    const isLinked = Boolean(group.profileId);
    const state: SpeakerRowState =
        saving?.groupId === group.id
            ? "saving"
            : failed?.groupId === group.id
              ? "error"
              : editing
                ? "editing"
                : confirmingUnlink && isLinked
                  ? "confirm-unlink"
                  : group.suggestion
                    ? "suggested"
                    : !isLinked
                      ? canEnrollVoiceprint
                          ? "no-match"
                          : "unlinked"
                      : group.hasVoiceprint
                        ? "linked"
                        : "voiceprint-missing";
    const data = {
        "data-state": state,
        "data-speaker-labels": group.rawLabels.join(","),
    };
    const save = (
        name: string,
        update: Omit<SpeakerReviewUpdate, "rawLabels">,
    ) =>
        onSave({
            groupId: group.id,
            name,
            update: { rawLabels: group.rawLabels, ...update },
        });
    const facts = [
        t("speakerReview.segments", { count: group.segmentCount }),
        group.totalDurationMs == null
            ? null
            : t("speakerReview.totalDuration", {
                  duration: formatSpeakerDuration(group.totalDurationMs),
              }),
    ].filter(Boolean);
    const renameButton = (
        <GhostButton
            data-control="speaker-rename"
            aria-label={t("speakerReview.renameAria", { name: group.name })}
            disabled={busy}
            onClick={onEdit}
        >
            {t("speakerReview.rename")}
        </GhostButton>
    );

    if (state === "saving") {
        return (
            <RowShell
                {...data}
                avatar={getAvatarLabel(saving?.name ?? group.name)}
                name={saving?.name ?? group.name}
                sub={t("common.saving")}
            >
                <GhostButton aria-busy="true" disabled>
                    <Spinner size="xs" aria-hidden="true" />
                    {t("common.save")}
                </GhostButton>
            </RowShell>
        );
    }

    if (state === "error" && failed) {
        return (
            <RowShell
                {...data}
                avatar={getAvatarLabel(failed.name)}
                name={failed.name}
                tone="danger"
                sub={
                    <span role="alert">
                        {t("speakerReview.saveFailedRetry")}
                    </span>
                }
            >
                {renameButton}
                <GhostButton
                    data-control="speaker-save-retry"
                    disabled={busy}
                    onClick={() => onSave(failed)}
                >
                    {t("common.retry")}
                </GhostButton>
            </RowShell>
        );
    }

    if (state === "editing") {
        return (
            <SpeakerEditRow
                {...data}
                group={group}
                profiles={profiles}
                busy={busy}
                onClose={onCloseEdit}
                onSave={save}
            />
        );
    }

    if (state === "suggested" && group.suggestion) {
        const suggestion = group.suggestion;
        return (
            <RowShell
                {...data}
                avatar={getAvatarLabel(group.name)}
                name={group.name}
                sub={[...facts, t("speakerReview.notLinked")].join(" · ")}
            >
                <div
                    className="flex min-w-0 max-w-full flex-wrap items-center gap-1.5 rounded-sm border border-signal-warning/30 bg-signal-warning/10 px-1.5 py-1"
                    data-part="speaker-suggestion"
                >
                    <span className="font-mono text-xs font-semibold text-signal-warning-strong">
                        {t("speakerReview.suggestion")}
                    </span>
                    <span className="min-w-0 truncate text-xs font-semibold text-foreground">
                        {suggestion.name}
                    </span>
                    {suggestion.similarity == null ? null : (
                        <span
                            className="font-mono text-xs text-muted-foreground max-sm:hidden"
                            title={t("speakerReview.similarity", {
                                score: suggestion.similarity.toFixed(2),
                            })}
                            data-part="speaker-suggestion-score"
                        >
                            {suggestion.similarity.toFixed(2)}
                        </span>
                    )}
                    <Button
                        type="button"
                        size="sm"
                        data-control="speaker-suggestion-link"
                        disabled={busy}
                        onClick={() =>
                            save(
                                suggestion.name,
                                buildSuggestionLink(suggestion),
                            )
                        }
                    >
                        {t("speakerReview.link")}
                    </Button>
                    <GhostButton
                        data-control="speaker-suggestion-dismiss"
                        disabled={busy}
                        onClick={() =>
                            save(group.rawLabels[0], {
                                profileId: null,
                                dismissSuggestion: true,
                            })
                        }
                    >
                        {t("speakerReview.notThisSpeaker")}
                    </GhostButton>
                </div>
                {renameButton}
            </RowShell>
        );
    }

    if (!isLinked) {
        const noMatch = state === "no-match";
        return (
            <RowShell
                {...data}
                avatar={noMatch ? "?" : getAvatarLabel(group.name)}
                name={group.name}
                tone={noMatch ? "warning" : "default"}
                sub={[
                    ...facts,
                    noMatch
                        ? t("speakerReview.noMatch")
                        : t("speakerReview.notLinked"),
                ].join(" · ")}
            >
                <SpeakerShareBar share={group.share} />
                {renameButton}
                {noMatch ? (
                    <GhostButton
                        data-control="speaker-create-profile"
                        disabled={busy}
                        onClick={onCreateProfile}
                    >
                        {t("speakerReview.createSaved")}
                    </GhostButton>
                ) : null}
            </RowShell>
        );
    }

    return (
        <RowShell
            {...data}
            avatar={getAvatarLabel(group.name)}
            name={group.name}
            sub={
                <>
                    <span>
                        {(state === "confirm-unlink"
                            ? facts
                            : [...facts, t("speakerReview.linked")]
                        ).join(" · ")}
                    </span>
                    {state !== "confirm-unlink" && showVoiceprints ? (
                        <VoiceprintBadge
                            ready={group.hasVoiceprint}
                            label={
                                group.hasVoiceprint
                                    ? t("speakerReview.voiceprintReady")
                                    : t("speakerReview.voiceprintMissing")
                            }
                        />
                    ) : null}
                </>
            }
            footer={
                state === "confirm-unlink" ? (
                    <div
                        className="flex flex-wrap items-center gap-2.5 rounded-md border border-destructive/20 bg-destructive/10 px-3 py-2.5 text-sm"
                        data-part="speaker-unlink-confirm"
                    >
                        <CircleAlert
                            className="size-3.5 shrink-0"
                            aria-hidden="true"
                        />
                        <span className="min-w-40 flex-1">
                            {t("speakerReview.confirmUnlinkPrefix")}
                            <strong className="font-semibold">
                                {group.name}
                            </strong>
                            {t("speakerReview.confirmUnlinkSuffix")}
                        </span>
                        <div className="ml-auto flex items-center gap-1.5">
                            <GhostButton
                                data-control="speaker-unlink-cancel"
                                onClick={() => setConfirmingUnlink(false)}
                            >
                                {t("common.cancel")}
                            </GhostButton>
                            <Button
                                type="button"
                                variant="destructive"
                                size="sm"
                                data-control="speaker-unlink-confirm"
                                disabled={busy}
                                onClick={() => {
                                    setConfirmingUnlink(false);
                                    save(group.name, { profileId: null });
                                }}
                            >
                                {t("speakerReview.unlink")}
                            </Button>
                        </div>
                    </div>
                ) : null
            }
        >
            {state === "confirm-unlink" ? null : (
                <>
                    <SpeakerShareBar share={group.share} />
                    {state === "voiceprint-missing" && canEnrollVoiceprint ? (
                        <Button
                            type="button"
                            size="sm"
                            data-control="speaker-register-voiceprint"
                            disabled={busy}
                            onClick={() =>
                                save(group.name, {
                                    profileId: group.profileId,
                                    enrollVoiceprint: true,
                                })
                            }
                        >
                            {t("speakerReview.registerVoiceprint")}
                        </Button>
                    ) : null}
                    {renameButton}
                    <GhostButton
                        data-control="speaker-unlink"
                        disabled={busy}
                        onClick={() => setConfirmingUnlink(true)}
                    >
                        {t("speakerReview.unlink")}
                    </GhostButton>
                </>
            )}
        </RowShell>
    );
}

function SpeakerEditRow({
    group,
    profiles,
    busy,
    onClose,
    onSave,
    ...data
}: {
    group: SpeakerGroup;
    profiles: SpeakerReviewProfile[];
    busy: boolean;
    onClose: () => void;
    onSave: (
        name: string,
        update: Omit<SpeakerReviewUpdate, "rawLabels">,
    ) => void;
} & { [key: `data-${string}`]: string }) {
    const { t } = useLanguage();
    // Until something is typed, every saved speaker is offered.
    const [draft, setDraft] = useState<string | null>(null);
    const inputId = `speaker-name-${encodeURIComponent(group.id)}`;
    const value = draft ?? group.name;
    const name = value.trim();
    const existing = name ? findProfileByName(profiles, name) : undefined;
    const matches = profiles.filter(
        (profile) =>
            draft == null ||
            profile.displayName.toLowerCase().includes(name.toLowerCase()),
    );
    const hasName =
        group.name !== group.rawLabels[0] || Boolean(group.profileId);
    // A saved speaker may be named like the original label; that name still
    // means the speaker.
    const restoresLabel =
        !name || (!existing && group.rawLabels.includes(name));
    const isUnchanged = restoresLabel
        ? !hasName
        : Boolean(group.profileId) &&
          name === group.name &&
          group.isInTranscript;
    const submit = () => {
        if (busy) return;
        onClose();
        if (isUnchanged) return;
        if (restoresLabel) {
            onSave(group.rawLabels[0], { profileId: null });
        } else if (existing) {
            onSave(existing.displayName, { profileId: existing.id });
        } else {
            onSave(name, { profileName: name });
        }
    };

    return (
        <RowShell
            {...data}
            avatar={getAvatarLabel(group.name)}
            name={
                <Field>
                    <FieldLabel className="sr-only" htmlFor={inputId}>
                        {t("speakerReview.renameAria", { name: group.name })}
                    </FieldLabel>
                    <Input
                        id={inputId}
                        className="h-8"
                        maxLength={100}
                        value={value}
                        placeholder={t("speakerReview.namePlaceholder")}
                        autoComplete="off"
                        autoFocus
                        data-control="speaker-name-input"
                        onFocus={(event) => event.target.select()}
                        onChange={(event) => setDraft(event.target.value)}
                        onKeyDown={(event) => {
                            // Enter also confirms an IME candidate.
                            if (event.nativeEvent.isComposing) return;
                            if (event.key === "Enter") {
                                event.preventDefault();
                                submit();
                            } else if (event.key === "Escape") {
                                event.preventDefault();
                                event.stopPropagation();
                                onClose();
                            }
                        }}
                    />
                </Field>
            }
            sub={
                draft == null ? null : (
                    <output>
                        {restoresLabel
                            ? t("speakerReview.willRestoreLabel")
                            : existing
                              ? existing.hasVoiceprint
                                  ? t("speakerReview.voiceprintReady")
                                  : t("speakerReview.voiceprintMissing")
                              : t("speakerReview.willCreate")}
                    </output>
                )
            }
            footer={
                <div
                    className="flex max-h-40 flex-col gap-px overflow-y-auto rounded-md border border-border bg-muted p-1"
                    data-list="speaker-name-options"
                >
                    {matches.map((profile) => (
                        <GhostButton
                            key={profile.id}
                            className="w-full justify-between hover:bg-card"
                            data-control="speaker-name-option"
                            onClick={() => setDraft(profile.displayName)}
                        >
                            <span className="truncate">
                                {profile.displayName}
                            </span>
                            <span className="text-xs text-muted-foreground">
                                {profile.hasVoiceprint
                                    ? t("speakerReview.voiceprintReady")
                                    : t("speakerReview.voiceprintMissing")}
                            </span>
                        </GhostButton>
                    ))}
                    {matches.length > 0 ? null : name && draft != null ? (
                        <GhostButton
                            className="w-full justify-start hover:bg-card"
                            data-control="speaker-name-create"
                            onClick={submit}
                        >
                            <Plus aria-hidden="true" />
                            <span className="truncate">
                                {t("speakerReview.createOption", { name })}
                            </span>
                        </GhostButton>
                    ) : (
                        <div className="px-2 py-1.5 text-xs text-muted-foreground">
                            <div className="font-semibold text-foreground">
                                {t("speakerReview.noSavedSpeakers")}
                            </div>
                            <div>{t("speakerReview.noSavedSpeakersHint")}</div>
                        </div>
                    )}
                </div>
            }
        >
            {hasName ? (
                <GhostButton
                    data-control="speaker-name-clear"
                    onClick={() => setDraft("")}
                >
                    {t("speakerReview.clearName")}
                </GhostButton>
            ) : null}
            <GhostButton data-control="speaker-name-cancel" onClick={onClose}>
                {t("common.cancel")}
            </GhostButton>
            <Button
                type="button"
                size="sm"
                data-control="speaker-name-save"
                disabled={busy}
                onClick={submit}
            >
                {t("common.save")}
            </Button>
        </RowShell>
    );
}

export function SpeakerRawRow({
    speaker,
    name,
    share,
    busy,
    saving,
    isPlaying,
    onPlay,
    onRestore,
}: {
    speaker: SpeakerReviewSpeaker;
    name: string;
    share: number;
    busy: boolean;
    saving: boolean;
    isPlaying: boolean;
    onPlay: () => void;
    onRestore: () => void;
}) {
    const { t } = useLanguage();
    const sampleText = speaker.sampleSegments[0]?.text?.trim();

    return (
        <RowShell
            data-state="raw-review"
            data-speaker-labels={speaker.rawLabel}
            name={name}
            sub={t("speakerReview.rawLabel", {
                label: speaker.rawLabel,
                percent: share,
            })}
            footer={
                sampleText ? (
                    <div
                        className="text-[13px] text-pretty text-muted-foreground"
                        data-part="speaker-sample-text"
                    >
                        {sampleText}
                    </div>
                ) : null
            }
        >
            <SpeakerShareBar share={share} />
            <GhostButton
                data-control="speaker-play-sample"
                disabled={!speaker.hasPlayableSample}
                aria-pressed={isPlaying}
                onClick={onPlay}
            >
                {isPlaying ? (
                    <Square aria-hidden="true" />
                ) : (
                    <Play aria-hidden="true" />
                )}
                {isPlaying
                    ? t("speakerReview.stopSample")
                    : t("speakerReview.playSample")}
            </GhostButton>
            <GhostButton
                data-control="speaker-restore-raw"
                aria-busy={saving}
                disabled={busy || name === speaker.rawLabel}
                onClick={onRestore}
            >
                {saving ? <Spinner size="xs" aria-hidden="true" /> : null}
                {t("speakerReview.restoreRaw")}
            </GhostButton>
        </RowShell>
    );
}
