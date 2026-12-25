"use client";

import { CircleAlert, Play, Plus, Square } from "lucide-react";
import { type ReactNode, useRef, useState } from "react";
import { useLanguage } from "@/components/language-provider";
import { StatusPill } from "@/components/ui/badge";
import { Banner } from "@/components/ui/banner";
import { Button } from "@/components/ui/button";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import {
    focusOptionListItem,
    OptionList,
    OptionListEmpty,
    OptionListItem,
} from "@/components/ui/option-list";
import { Progress } from "@/components/ui/progress";
import { Skeleton } from "@/components/ui/skeleton";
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
import { SpeakerAvatar, type SpeakerTone } from "./speaker-avatar";
import styles from "./speaker-row.module.css";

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

function RowShell({
    avatar,
    name,
    sub,
    tone = "default",
    children,
    footer,
    ...data
}: {
    avatar?: { name: string; tone?: SpeakerTone };
    name: ReactNode;
    sub?: ReactNode;
    tone?: "default" | "warning" | "danger";
    children?: ReactNode;
    footer?: ReactNode;
} & { [key: `data-${string}`]: string | undefined }) {
    return (
        <li
            className={styles.row}
            data-item="speaker-row"
            data-slot="speaker-row"
            {...data}
        >
            <div className={styles.main}>
                {avatar ? <SpeakerAvatar {...avatar} /> : null}
                <div className={styles.identity}>
                    {typeof name === "string" ? (
                        <span
                            className={styles.name}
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
                                styles.facts,
                                tone !== "default" && styles[tone],
                            )}
                            data-part="speaker-row-sub"
                        >
                            {sub}
                        </div>
                    ) : null}
                </div>
                {children ? (
                    // Wraps below the name as one group when space runs out.
                    <div className={styles.controls}>{children}</div>
                ) : null}
            </div>
            {footer}
        </li>
    );
}

function SpeakerShareBar({ share }: { share: number }) {
    const { t } = useLanguage();
    const label = t("speakerReview.share", { percent: share });
    return (
        <Progress
            className={styles.share}
            data-part="speaker-row-share"
            label={label}
            size="xs"
            tone="accent"
            value={share}
            valueText={label}
        />
    );
}

export function VoiceprintBadge({
    className,
    ready,
    label,
}: {
    className?: string;
    ready: boolean;
    label: string;
}) {
    return (
        <StatusPill
            className={className}
            data-part="speaker-voiceprint"
            data-state={ready ? "ready" : "missing"}
            tone={ready ? "ok" : "neu"}
        >
            {label}
        </StatusPill>
    );
}

export function SpeakerRow({
    group,
    avatarTone,
    profiles,
    canEnrollVoiceprint,
    showVoiceprints,
    saving,
    failed,
    editing,
    defaultConfirmingUnlink = false,
    onEdit,
    onCloseEdit,
    onSave,
    onCreateProfile,
}: {
    defaultConfirmingUnlink?: boolean;
    group: SpeakerGroup;
    avatarTone?: SpeakerTone;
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
    const [confirmingUnlink, setConfirmingUnlink] = useState(
        defaultConfirmingUnlink,
    );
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
        <Button
            type="button"
            size="sm"
            variant="ghost"
            data-control="speaker-rename"
            aria-label={t("speakerReview.renameAria", { name: group.name })}
            disabled={busy}
            onClick={onEdit}
        >
            {t("speakerReview.rename")}
        </Button>
    );

    if (state === "saving") {
        return (
            <RowShell
                {...data}
                avatar={{ name: saving?.name ?? group.name, tone: avatarTone }}
                name={saving?.name ?? group.name}
                sub={t("common.saving")}
            >
                <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    aria-busy="true"
                    disabled
                >
                    <Spinner size="sm" aria-hidden="true" />
                    {t("common.save")}
                </Button>
            </RowShell>
        );
    }

    if (state === "error" && failed) {
        return (
            <RowShell
                {...data}
                avatar={{ name: failed.name, tone: avatarTone }}
                name={failed.name}
                tone="danger"
                sub={
                    <span role="alert">
                        {t("speakerReview.saveFailedRetry")}
                    </span>
                }
            >
                {renameButton}
                <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    data-control="speaker-save-retry"
                    disabled={busy}
                    onClick={() => onSave(failed)}
                >
                    {t("common.retry")}
                </Button>
            </RowShell>
        );
    }

    if (state === "editing") {
        return (
            <SpeakerEditRow
                {...data}
                avatarTone={avatarTone}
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
                avatar={{ name: group.name, tone: avatarTone }}
                name={group.name}
                sub={[...facts, t("speakerReview.notLinked")].join(" · ")}
            >
                <div
                    className={styles.suggestion}
                    data-part="speaker-suggestion"
                >
                    <span className={styles.suggestionLabel}>
                        {t("speakerReview.suggestion")}
                    </span>
                    <span className={styles.suggestionName}>
                        {suggestion.name}
                    </span>
                    {suggestion.similarity == null ? null : (
                        <span
                            className={styles.score}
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
                    <Button
                        type="button"
                        size="sm"
                        variant="ghost"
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
                    </Button>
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
                avatar={
                    noMatch
                        ? { name: "?", tone: "unknown" }
                        : { name: group.name, tone: avatarTone }
                }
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
                    <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        data-control="speaker-create-profile"
                        disabled={busy}
                        onClick={onCreateProfile}
                    >
                        {t("speakerReview.createSaved")}
                    </Button>
                ) : null}
            </RowShell>
        );
    }

    return (
        <RowShell
            {...data}
            avatar={{ name: group.name, tone: avatarTone }}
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
                    <Banner
                        actions={
                            <>
                                <Button
                                    data-control="speaker-unlink-cancel"
                                    onClick={() => setConfirmingUnlink(false)}
                                    size="sm"
                                    type="button"
                                    variant="ghost"
                                >
                                    {t("common.cancel")}
                                </Button>
                                <Button
                                    data-control="speaker-unlink-confirm"
                                    disabled={busy}
                                    onClick={() => {
                                        setConfirmingUnlink(false);
                                        save(group.name, { profileId: null });
                                    }}
                                    size="sm"
                                    type="button"
                                    variant="danger"
                                >
                                    {t("speakerReview.unlink")}
                                </Button>
                            </>
                        }
                        data-part="speaker-unlink-confirm"
                        icon={<CircleAlert />}
                        title={
                            <span className={styles.confirm}>
                                {t("speakerReview.confirmUnlinkPrefix")}
                                <strong>{group.name}</strong>
                                {t("speakerReview.confirmUnlinkSuffix")}
                            </span>
                        }
                        tone="err"
                    />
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
                    <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        data-control="speaker-unlink"
                        disabled={busy}
                        onClick={() => setConfirmingUnlink(true)}
                    >
                        {t("speakerReview.unlink")}
                    </Button>
                </>
            )}
        </RowShell>
    );
}

function SpeakerEditRow({
    avatarTone,
    group,
    profiles,
    busy,
    onClose,
    onSave,
    ...data
}: {
    avatarTone?: SpeakerTone;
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
    const optionsRef = useRef<HTMLDivElement | null>(null);
    const inputRef = useRef<HTMLInputElement | null>(null);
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
            avatar={{ name: group.name, tone: avatarTone }}
            name={
                <Field>
                    <FieldLabel className="sr-only" htmlFor={inputId}>
                        {t("speakerReview.renameAria", { name: group.name })}
                    </FieldLabel>
                    <Input
                        id={inputId}
                        ref={inputRef}
                        variant="sans"
                        maxLength={100}
                        value={value}
                        placeholder={t("speakerReview.namePlaceholder")}
                        autoComplete="off"
                        autoFocus
                        data-control="speaker-name-input"
                        onFocus={(event) => event.target.select()}
                        onChange={(event) => setDraft(event.target.value)}
                        onKeyDown={(event) => {
                            // Handled here, so that a sheet around it stays open.
                            if (event.key === "Escape") event.preventDefault();
                            // Enter also confirms an IME candidate.
                            if (event.nativeEvent.isComposing) return;
                            if (event.key === "ArrowDown") {
                                if (
                                    focusOptionListItem(
                                        optionsRef.current,
                                        "first",
                                    )
                                ) {
                                    event.preventDefault();
                                }
                            } else if (event.key === "ArrowUp") {
                                if (
                                    focusOptionListItem(
                                        optionsRef.current,
                                        "last",
                                    )
                                ) {
                                    event.preventDefault();
                                }
                            } else if (event.key === "Enter") {
                                event.preventDefault();
                                submit();
                            } else if (event.key === "Escape") {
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
                matches.length > 0 || (name && draft != null) ? (
                    <OptionList
                        aria-label={t("speakerReview.title")}
                        data-list="speaker-name-options"
                        onEscape={onClose}
                        ref={optionsRef}
                        surface="inline"
                    >
                        {matches.map((profile) => (
                            <OptionListItem
                                data-control="speaker-name-option"
                                key={profile.id}
                                onClick={() => {
                                    setDraft(profile.displayName);
                                    inputRef.current?.focus({
                                        preventScroll: true,
                                    });
                                }}
                                trailing={
                                    profile.hasVoiceprint
                                        ? t("speakerReview.voiceprintReady")
                                        : t("speakerReview.voiceprintMissing")
                                }
                            >
                                {profile.displayName}
                            </OptionListItem>
                        ))}
                        {matches.length === 0 && name && draft != null ? (
                            <OptionListItem
                                data-control="speaker-name-create"
                                leading={<Plus aria-hidden="true" />}
                                onClick={submit}
                            >
                                {t("speakerReview.createOption", { name })}
                            </OptionListItem>
                        ) : null}
                    </OptionList>
                ) : (
                    <OptionListEmpty
                        data-list="speaker-name-options"
                        surface="inline"
                    >
                        <div className={cn("px-2 py-1.5", styles.hint)}>
                            <strong>
                                {t("speakerReview.noSavedSpeakers")}
                            </strong>
                            {t("speakerReview.noSavedSpeakersHint")}
                        </div>
                    </OptionListEmpty>
                )
            }
        >
            {hasName ? (
                <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    data-control="speaker-name-clear"
                    onClick={() => setDraft("")}
                >
                    {t("speakerReview.clearName")}
                </Button>
            ) : null}
            <Button
                type="button"
                size="sm"
                variant="ghost"
                data-control="speaker-name-cancel"
                onClick={onClose}
            >
                {t("common.cancel")}
            </Button>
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
                        className={styles.sample}
                        data-part="speaker-sample-text"
                    >
                        {sampleText}
                    </div>
                ) : null
            }
        >
            <SpeakerShareBar share={share} />
            <Button
                type="button"
                size="sm"
                variant="ghost"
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
            </Button>
            <Button
                type="button"
                size="sm"
                variant="ghost"
                data-control="speaker-restore-raw"
                aria-busy={saving}
                disabled={busy || name === speaker.rawLabel}
                onClick={onRestore}
            >
                {saving ? <Spinner size="sm" aria-hidden="true" /> : null}
                {t("speakerReview.restoreRaw")}
            </Button>
        </RowShell>
    );
}

/** Rows of the same shape while the speakers are being read. */
export function SpeakerListSkeleton({ label }: { label: string }) {
    return (
        <ul
            aria-busy="true"
            aria-label={label}
            aria-live="polite"
            className="m-0 flex list-none flex-col gap-1.5 p-0"
        >
            {["w-2/5", "w-[30%]", "w-1/5"].map((width) => (
                <li className={styles.row} key={width}>
                    <div className={styles.main}>
                        <Skeleton className="mr-2 size-7" shape="round" />
                        <div className={styles.identity}>
                            <Skeleton className={cn("h-3.5", width)} />
                            <Skeleton className="h-2.5 w-1/4" />
                        </div>
                        <Skeleton className="h-1 w-25" />
                    </div>
                </li>
            ))}
        </ul>
    );
}
