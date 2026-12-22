"use client";

import { AlertCircle, RefreshCw, UserRound } from "lucide-react";
import type { ReactNode } from "react";
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { useLanguage } from "@/components/language-provider";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useConfirmDialog } from "@/components/ui/confirm-dialog";
import {
    Empty,
    EmptyDescription,
    EmptyHeader,
    EmptyMedia,
    EmptyTitle,
} from "@/components/ui/empty";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import {
    SettingsActionButton,
    SettingsGroup,
    SettingsRow,
} from "@/features/settings/components/settings-section-primitives";
import { localizeVoScriptMessage } from "@/features/settings/voscript-messages";
import { formatDateTime } from "@/lib/format-date";
import { cn } from "@/lib/utils";

interface SpeakerProfile {
    id: string;
    displayName: string;
    voiceprintRef: string | null;
    createdAt: string;
    updatedAt: string;
    assignmentCount: number;
}

interface RemoteVoiceprint {
    id: string;
    displayName: string;
    sampleCount?: number | null;
    createdAt: string | null;
    updatedAt: string | null;
}

type SpeakerProfileRetryDescriptor =
    | { mutation: "create"; profileId: string }
    | { mutation: "update"; profileId: string }
    | { mutation: "delete"; profileId: string };

type FailedSpeakerProfileOperation =
    | {
          mutation: "create";
          retry: Extract<SpeakerProfileRetryDescriptor, { mutation: "create" }>;
      }
    | {
          mutation: "update";
          retry: Extract<SpeakerProfileRetryDescriptor, { mutation: "update" }>;
      }
    | {
          mutation: "delete";
          retry: Extract<SpeakerProfileRetryDescriptor, { mutation: "delete" }>;
      };

const committedWriteFollowupFailureCode =
    "SPEAKER_PROFILE_WRITE_COMMITTED_INDEX_FOLLOWUP_FAILED";

function readCommittedWriteFollowupFailure(
    data: unknown,
): FailedSpeakerProfileOperation | null {
    if (!data || typeof data !== "object") {
        return null;
    }

    const response = data as Record<string, unknown>;
    const retry = response.retry;
    if (
        response.code !== committedWriteFollowupFailureCode ||
        !retry ||
        typeof retry !== "object"
    ) {
        return null;
    }

    const descriptor = retry as Record<string, unknown>;
    if (typeof descriptor.profileId !== "string" || !descriptor.profileId) {
        return null;
    }

    switch (descriptor.mutation) {
        case "create":
            return {
                mutation: "create",
                retry: {
                    mutation: "create",
                    profileId: descriptor.profileId,
                },
            };
        case "update":
            return {
                mutation: "update",
                retry: {
                    mutation: "update",
                    profileId: descriptor.profileId,
                },
            };
        case "delete":
            return {
                mutation: "delete",
                retry: {
                    mutation: "delete",
                    profileId: descriptor.profileId,
                },
            };
        default:
            return null;
    }
}

function formatTimestamp(value: string | null, isZh: boolean) {
    if (!value) {
        return null;
    }

    const date = new Date(value);
    return Number.isNaN(date.getTime())
        ? value
        : formatDateTime(date, "absolute", isZh ? "zh-CN" : "en");
}

function RegistryNotice({
    action,
    children,
    tone = "neutral",
}: {
    action?: ReactNode;
    children: ReactNode;
    tone?: "danger" | "neutral";
}) {
    return (
        <Alert
            className={cn("mb-2", tone === "neutral" && "bg-muted")}
            density="comfortable"
            variant={tone === "danger" ? "destructiveSoft" : "default"}
        >
            <AlertCircle aria-hidden="true" />
            <AlertDescription density="comfortable" className="[&_p]:text-xs">
                <p>{children}</p>
                {action ? <div className="mt-2">{action}</div> : null}
            </AlertDescription>
        </Alert>
    );
}

function RegistrySkeleton({ label }: { label: string }) {
    return (
        <div className="flex flex-col gap-2">
            <output className="sr-only">{label}</output>
            {["first", "second", "third"].map((row) => (
                <div
                    key={row}
                    aria-hidden="true"
                    className="grid grid-cols-[32px_minmax(0,1fr)_72px] items-center gap-3 rounded-[9px] border border-border bg-muted px-2.5 py-2"
                >
                    <Skeleton className="size-[30px] rounded-full bg-foreground/10" />
                    <Skeleton className="h-3 w-1/2 bg-foreground/10" />
                    <Skeleton className="h-3 w-full bg-foreground/10" />
                </div>
            ))}
        </div>
    );
}

function RegistryEmpty({ hint, title }: { hint: string; title: string }) {
    return (
        <Empty role="status" variant="subtle" className="border-border">
            <EmptyMedia variant="subtleIcon">
                <UserRound aria-hidden="true" className="size-4" />
            </EmptyMedia>
            <EmptyHeader>
                <EmptyTitle className="text-[13px] font-semibold tracking-normal">
                    {title}
                </EmptyTitle>
                <EmptyDescription variant="popover">{hint}</EmptyDescription>
            </EmptyHeader>
        </Empty>
    );
}

function RegistryError({
    message,
    onRetry,
    retryLabel,
    title,
}: {
    message: string;
    onRetry: () => void;
    retryLabel: string;
    title: string;
}) {
    return (
        <Empty role="alert" variant="subtle" className="border-border">
            <EmptyMedia variant="dangerIcon">
                <AlertCircle aria-hidden="true" className="size-4" />
            </EmptyMedia>
            <EmptyHeader>
                <EmptyTitle className="text-[13px] font-semibold tracking-normal">
                    {title}
                </EmptyTitle>
                <EmptyDescription variant="popover">{message}</EmptyDescription>
            </EmptyHeader>
            <SettingsActionButton className="mt-1.5" onClick={onRetry}>
                {retryLabel}
            </SettingsActionButton>
        </Empty>
    );
}

/** One saved speaker or voiceprint; the name turns into a field on rename. */
function RegistryRow({
    busy,
    detail,
    disabled,
    inputId,
    labels,
    linked,
    name,
    onDelete,
    onRename,
    pill,
}: {
    busy: boolean;
    detail: string;
    /** Another row of the same list is being saved. */
    disabled: boolean;
    inputId: string;
    labels: {
        cancel: string;
        delete: string;
        deleteName: string;
        name: string;
        rename: string;
        renameName: string;
        save: string;
    };
    linked: boolean;
    name: string;
    onDelete: () => void;
    /** Resolves to whether the new name was stored. */
    onRename: (name: string) => Promise<boolean>;
    pill: string;
}) {
    const [draft, setDraft] = useState<string | null>(null);
    const inputRef = useRef<HTMLInputElement>(null);
    const rowRef = useRef<HTMLLIElement>(null);
    const renameRef = useRef<HTMLButtonElement>(null);
    const wasEditingRef = useRef(false);
    const isEditing = draft !== null;

    useEffect(() => {
        if (isEditing) {
            // Saving disables the field, so a failed save hands focus back.
            if (busy) return;
            inputRef.current?.focus();
            if (!wasEditingRef.current) inputRef.current?.select();
        } else if (wasEditingRef.current) {
            renameRef.current?.focus();
        }
        wasEditingRef.current = isEditing;
    }, [busy, isEditing]);

    // The settings dialog closes on Escape, which would drop every draft.
    useEffect(() => {
        if (!isEditing) return;
        const cancelOnEscape = (event: KeyboardEvent) => {
            if (
                event.key !== "Escape" ||
                !(event.target instanceof Node) ||
                !rowRef.current?.contains(event.target)
            ) {
                return;
            }
            event.stopImmediatePropagation();
            // Escape first dismisses the candidates of an input method.
            if (event.isComposing || busy) return;
            event.preventDefault();
            setDraft(null);
        };
        window.addEventListener("keydown", cancelOnEscape, true);
        return () =>
            window.removeEventListener("keydown", cancelOnEscape, true);
    }, [busy, isEditing]);

    const save = async () => {
        if (draft === null || disabled || busy) return;
        if (await onRename(draft)) setDraft(null);
    };

    return (
        <li
            ref={rowRef}
            aria-busy={busy}
            className="grid min-w-0 grid-cols-[32px_minmax(0,1fr)] items-center gap-x-3 gap-y-2.5 rounded-[9px] border border-border bg-muted px-2.5 py-2 sm:grid-cols-[32px_minmax(0,1fr)_auto_auto]"
        >
            <Avatar aria-hidden="true" className="size-[30px]">
                <AvatarFallback
                    className={cn(
                        "text-[11px] font-bold",
                        linked
                            ? "bg-primary/15 text-primary"
                            : "bg-[color-mix(in_srgb,var(--signal-warning)_18%,transparent)] text-foreground",
                    )}
                >
                    {name.trim().slice(0, 1).toUpperCase() || "#"}
                </AvatarFallback>
            </Avatar>
            <div className="flex min-w-0 flex-col gap-0.5">
                {isEditing ? (
                    <>
                        <Label className="sr-only" htmlFor={inputId}>
                            {labels.name}
                        </Label>
                        <Input
                            ref={inputRef}
                            id={inputId}
                            aria-describedby={`${inputId}-description`}
                            className="h-[30px] px-2.5 text-xs md:text-xs"
                            disabled={busy}
                            value={draft}
                            onChange={(event) => setDraft(event.target.value)}
                            onKeyDown={(event) => {
                                if (
                                    event.key === "Enter" &&
                                    !event.nativeEvent.isComposing
                                ) {
                                    void save();
                                }
                            }}
                        />
                    </>
                ) : (
                    <span
                        className="truncate text-[12.5px] leading-normal font-semibold text-foreground"
                        title={name}
                    >
                        {name}
                    </span>
                )}
                <span
                    id={`${inputId}-description`}
                    className="truncate font-mono text-[11px] leading-normal font-medium text-muted-foreground"
                    title={detail}
                >
                    {detail}
                </span>
            </div>
            <Badge
                variant="outline"
                className={cn(
                    "col-span-2 h-5 justify-self-start px-2 py-0 text-[10.5px] font-semibold before:size-[5px] before:rounded-full before:bg-current sm:col-span-1",
                    linked
                        ? "border-[color-mix(in_srgb,var(--signal-success)_30%,transparent)] bg-[color-mix(in_srgb,var(--signal-success)_14%,transparent)] text-[var(--signal-success)]"
                        : "border-[color-mix(in_srgb,var(--signal-warning)_32%,transparent)] bg-[color-mix(in_srgb,var(--signal-warning)_18%,transparent)] text-[color-mix(in_srgb,var(--signal-warning)_65%,var(--fg-primary))]",
                )}
            >
                {pill}
            </Badge>
            <div className="col-span-2 flex items-center gap-1.5 justify-self-end sm:col-span-1">
                {isEditing ? (
                    <>
                        <SettingsActionButton
                            aria-busy={busy}
                            disabled={disabled || busy || !draft.trim()}
                            onClick={() => void save()}
                            variant="default"
                        >
                            {labels.save}
                            {busy ? (
                                <Spinner size="2xs" aria-hidden="true" />
                            ) : null}
                        </SettingsActionButton>
                        <SettingsActionButton
                            disabled={busy}
                            onClick={() => setDraft(null)}
                        >
                            {labels.cancel}
                        </SettingsActionButton>
                    </>
                ) : (
                    <>
                        <SettingsActionButton
                            ref={renameRef}
                            aria-label={labels.renameName}
                            disabled={disabled || busy}
                            onClick={() => setDraft(name)}
                        >
                            {labels.rename}
                        </SettingsActionButton>
                        <SettingsActionButton
                            aria-label={labels.deleteName}
                            disabled={disabled || busy}
                            onClick={onDelete}
                        >
                            {labels.delete}
                        </SettingsActionButton>
                    </>
                )}
            </div>
        </li>
    );
}

export function SpeakerProfilesPanel({
    connectionRevision = 0,
}: {
    /** Changes after the service connection is saved, to reload voiceprints. */
    connectionRevision?: number;
}) {
    const { language } = useLanguage();
    const isZh = language === "zh-CN";
    const confirm = useConfirmDialog();

    const [profiles, setProfiles] = useState<SpeakerProfile[]>([]);
    const [voiceprints, setVoiceprints] = useState<RemoteVoiceprint[]>([]);
    const [isProfilesLoading, setIsProfilesLoading] = useState(true);
    const [isVoiceprintsLoading, setIsVoiceprintsLoading] = useState(true);
    const [localSavingId, setLocalSavingId] = useState<string | null>(null);
    const [voiceprintSavingId, setVoiceprintSavingId] = useState<string | null>(
        null,
    );
    const [newName, setNewName] = useState("");
    const [voiceprintsAvailable, setVoiceprintsAvailable] = useState(false);
    const [voiceprintsReason, setVoiceprintsReason] = useState<string | null>(
        null,
    );
    const [profilesError, setProfilesError] = useState<string | null>(null);
    const [voiceprintsError, setVoiceprintsError] = useState<string | null>(
        null,
    );
    const [failedSpeakerProfileOperation, setFailedSpeakerProfileOperation] =
        useState<FailedSpeakerProfileOperation | null>(null);
    const [
        isRetryingSpeakerProfileOperation,
        setIsRetryingSpeakerProfileOperation,
    ] = useState(false);

    const latestProfilesLoadRef = useRef(0);
    const latestVoiceprintsLoadRef = useRef(0);

    const refreshProfiles = useCallback(async () => {
        latestProfilesLoadRef.current += 1;
        const loadId = latestProfilesLoadRef.current;
        const isStale = () => latestProfilesLoadRef.current !== loadId;
        setIsProfilesLoading(true);
        setProfilesError(null);
        try {
            const response = await fetch("/api/speakers/profiles", {
                cache: "no-store",
            });
            const data = await response.json();
            if (isStale()) return;
            if (!response.ok) {
                const message = localizeVoScriptMessage(
                    data.error || "Failed to fetch speaker profiles",
                    isZh,
                );
                setProfilesError(message);
                toast.error(message);
                return;
            }
            setProfiles(data.profiles ?? []);
        } catch {
            if (isStale()) return;
            const message = localizeVoScriptMessage(
                "Failed to fetch speaker profiles",
                isZh,
            );
            setProfilesError(message);
            toast.error(message);
        } finally {
            if (!isStale()) setIsProfilesLoading(false);
        }
    }, [isZh]);

    const refreshVoiceprints = useCallback(async () => {
        latestVoiceprintsLoadRef.current += 1;
        const loadId = latestVoiceprintsLoadRef.current;
        const isStale = () => latestVoiceprintsLoadRef.current !== loadId;
        const showError = (message: string) => {
            const localized = localizeVoScriptMessage(message, isZh);
            setVoiceprints([]);
            setVoiceprintsAvailable(false);
            setVoiceprintsReason(null);
            setVoiceprintsError(localized);
            toast.error(localized);
        };
        setIsVoiceprintsLoading(true);
        setVoiceprintsError(null);

        try {
            const response = await fetch("/api/voiceprints", {
                cache: "no-store",
            });
            const data = await response.json();
            if (isStale()) return;

            if (!response.ok) {
                showError(data.error || "Failed to fetch remote voiceprints");
                return;
            }

            setVoiceprints(data.voiceprints ?? []);
            setVoiceprintsAvailable(Boolean(data.available));
            setVoiceprintsReason(
                typeof data.reason === "string" ? data.reason : null,
            );
        } catch {
            if (!isStale()) showError("Failed to fetch remote voiceprints");
        } finally {
            if (!isStale()) setIsVoiceprintsLoading(false);
        }
    }, [isZh]);

    useEffect(() => {
        void refreshProfiles();
    }, [refreshProfiles]);

    // biome-ignore lint/correctness/useExhaustiveDependencies: A saved connection changes which service answers, so its voiceprints are read again.
    useEffect(() => {
        setVoiceprints([]);
        void refreshVoiceprints();
    }, [connectionRevision, refreshVoiceprints]);

    const handleRetrySpeakerProfileOperation = useCallback(async () => {
        if (
            !failedSpeakerProfileOperation ||
            isRetryingSpeakerProfileOperation
        ) {
            return;
        }

        setIsRetryingSpeakerProfileOperation(true);
        try {
            const response = await fetch("/api/speakers/profiles/retry", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(failedSpeakerProfileOperation.retry),
            });
            const data = await response.json();
            if (!response.ok) {
                const retryFailure = readCommittedWriteFollowupFailure(data);
                if (
                    retryFailure &&
                    retryFailure.mutation ===
                        failedSpeakerProfileOperation.mutation
                ) {
                    setFailedSpeakerProfileOperation(retryFailure);
                } else {
                    setFailedSpeakerProfileOperation(null);
                }
                toast.error(
                    data.error ||
                        (isZh
                            ? "说话人档案更新仍未完成"
                            : "Speaker profile update is still incomplete"),
                );
                return;
            }

            setFailedSpeakerProfileOperation(null);
            await refreshProfiles();
            toast.success(
                isZh
                    ? "说话人档案更新已完成"
                    : "Speaker profile update completed",
            );
        } catch {
            toast.error(
                isZh
                    ? "说话人档案更新仍未完成"
                    : "Speaker profile update is still incomplete",
            );
        } finally {
            setIsRetryingSpeakerProfileOperation(false);
        }
    }, [
        failedSpeakerProfileOperation,
        isRetryingSpeakerProfileOperation,
        isZh,
        refreshProfiles,
    ]);

    const handleCreate = useCallback(async () => {
        const displayName = newName.trim();
        if (!displayName) {
            toast.error(
                isZh ? "必须填写说话人名称" : "Speaker name is required",
            );
            return;
        }

        setLocalSavingId("new");
        try {
            const response = await fetch("/api/speakers/profiles", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    displayName,
                }),
            });
            const data = await response.json();
            if (!response.ok) {
                const retryFailure = readCommittedWriteFollowupFailure(data);
                if (retryFailure) {
                    setFailedSpeakerProfileOperation(retryFailure);
                    setNewName("");
                    await refreshProfiles();
                    toast.error(
                        isZh
                            ? "说话人档案已创建，但更新尚未完成"
                            : "Speaker profile was created, but its update is incomplete",
                    );
                    return;
                }
                toast.error(
                    data.error ||
                        (isZh
                            ? "创建说话人档案失败"
                            : "Failed to create speaker profile"),
                );
                return;
            }

            setNewName("");
            await refreshProfiles();
            toast.success(
                isZh ? "说话人档案已创建" : "Speaker profile created",
            );
        } catch {
            toast.error(
                isZh
                    ? "创建说话人档案失败"
                    : "Failed to create speaker profile",
            );
        } finally {
            setLocalSavingId(null);
        }
    }, [isZh, newName, refreshProfiles]);

    const handleUpdate = useCallback(
        async (profile: SpeakerProfile, name: string) => {
            const displayName = name.trim();
            if (!displayName) {
                toast.error(
                    isZh ? "必须填写说话人名称" : "Speaker name is required",
                );
                return false;
            }

            setLocalSavingId(profile.id);
            try {
                const response = await fetch(
                    `/api/speakers/profiles/${profile.id}`,
                    {
                        method: "PATCH",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({ displayName }),
                    },
                );
                const data = await response.json();
                if (!response.ok) {
                    const retryFailure =
                        readCommittedWriteFollowupFailure(data);
                    if (retryFailure) {
                        setFailedSpeakerProfileOperation(retryFailure);
                        await refreshProfiles();
                        toast.error(
                            isZh
                                ? "说话人档案已更新，但更新尚未完成"
                                : "Speaker profile was updated, but its update is incomplete",
                        );
                        return true;
                    }
                    toast.error(
                        data.error ||
                            (isZh
                                ? "更新说话人档案失败"
                                : "Failed to update speaker profile"),
                    );
                    return false;
                }
                await refreshProfiles();
                toast.success(
                    isZh ? "说话人档案已更新" : "Speaker profile updated",
                );
                return true;
            } catch {
                toast.error(
                    isZh
                        ? "更新说话人档案失败"
                        : "Failed to update speaker profile",
                );
                return false;
            } finally {
                setLocalSavingId(null);
            }
        },
        [isZh, refreshProfiles],
    );

    const handleDelete = useCallback(
        async (profile: SpeakerProfile) => {
            const confirmed = await confirm({
                title: isZh ? "确认操作" : "Confirm action",
                description: isZh
                    ? `确定删除说话人“${profile.displayName}”吗？已有录音中的说话人标注不会自动重写。`
                    : `Delete speaker "${profile.displayName}"? Existing recording speaker labels will not be rewritten automatically.`,
                confirmLabel: isZh ? "确认" : "Confirm",
                cancelLabel: isZh ? "取消" : "Cancel",
            });
            if (!confirmed) {
                return;
            }

            setLocalSavingId(profile.id);
            try {
                const response = await fetch(
                    `/api/speakers/profiles/${profile.id}`,
                    {
                        method: "DELETE",
                    },
                );
                const data = await response.json();
                if (!response.ok) {
                    const retryFailure =
                        readCommittedWriteFollowupFailure(data);
                    if (retryFailure) {
                        setFailedSpeakerProfileOperation(retryFailure);
                        await refreshProfiles();
                        toast.error(
                            isZh
                                ? "说话人档案已删除，但更新尚未完成"
                                : "Speaker profile was deleted, but its update is incomplete",
                        );
                        return;
                    }
                    toast.error(
                        data.error ||
                            (isZh
                                ? "删除说话人档案失败"
                                : "Failed to delete speaker profile"),
                    );
                    return;
                }
                await refreshProfiles();
                toast.success(
                    isZh ? "说话人档案已删除" : "Speaker profile deleted",
                );
            } catch {
                toast.error(
                    isZh
                        ? "删除说话人档案失败"
                        : "Failed to delete speaker profile",
                );
            } finally {
                setLocalSavingId(null);
            }
        },
        [confirm, isZh, refreshProfiles],
    );

    const handleRenameVoiceprint = useCallback(
        async (voiceprint: RemoteVoiceprint, name: string) => {
            const displayName = name.trim();
            if (!displayName) {
                toast.error(
                    isZh ? "必须填写声纹名称" : "Voiceprint name is required",
                );
                return false;
            }

            setVoiceprintSavingId(voiceprint.id);
            try {
                const response = await fetch(
                    `/api/voiceprints/${voiceprint.id}`,
                    {
                        method: "PATCH",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({ displayName }),
                    },
                );
                const data = await response.json();
                if (!response.ok) {
                    toast.error(
                        localizeVoScriptMessage(data.error || "", isZh) ||
                            (isZh
                                ? "重命名远端声纹失败"
                                : "Failed to rename remote voiceprint"),
                    );
                    return false;
                }

                await refreshVoiceprints();
                toast.success(
                    isZh ? "远端声纹已重命名" : "Remote voiceprint renamed",
                );
                return true;
            } catch {
                toast.error(
                    isZh
                        ? "重命名远端声纹失败"
                        : "Failed to rename remote voiceprint",
                );
                return false;
            } finally {
                setVoiceprintSavingId(null);
            }
        },
        [isZh, refreshVoiceprints],
    );

    const handleDeleteVoiceprint = useCallback(
        async (voiceprint: RemoteVoiceprint) => {
            const confirmed = await confirm({
                title: isZh ? "确认操作" : "Confirm action",
                description: isZh
                    ? `确定删除远端声纹“${voiceprint.displayName}”吗？本地说话人档案不会自动同步修改。`
                    : `Delete remote voiceprint "${voiceprint.displayName}"? Local speaker profiles will not be changed automatically.`,
                confirmLabel: isZh ? "确认" : "Confirm",
                cancelLabel: isZh ? "取消" : "Cancel",
            });
            if (!confirmed) {
                return;
            }

            setVoiceprintSavingId(voiceprint.id);
            try {
                const response = await fetch(
                    `/api/voiceprints/${voiceprint.id}`,
                    {
                        method: "DELETE",
                    },
                );
                const data = await response.json();
                if (!response.ok) {
                    toast.error(
                        localizeVoScriptMessage(data.error || "", isZh) ||
                            (isZh
                                ? "删除远端声纹失败"
                                : "Failed to delete remote voiceprint"),
                    );
                    return;
                }

                await refreshVoiceprints();
                toast.success(
                    isZh ? "远端声纹已删除" : "Remote voiceprint deleted",
                );
            } catch {
                toast.error(
                    isZh
                        ? "删除远端声纹失败"
                        : "Failed to delete remote voiceprint",
                );
            } finally {
                setVoiceprintSavingId(null);
            }
        },
        [confirm, isZh, refreshVoiceprints],
    );

    const isCreatingSpeakerProfile = localSavingId === "new";
    const isCreateSpeakerDisabled =
        isCreatingSpeakerProfile || newName.trim().length === 0;
    const retryLabel = isZh ? "重试" : "Retry";
    const rowLabels = {
        cancel: isZh ? "取消" : "Cancel",
        delete: isZh ? "删除" : "Delete",
        rename: isZh ? "重命名" : "Rename",
        save: isZh ? "保存" : "Save",
    };

    const describeProfile = (profile: SpeakerProfile) => {
        const sampleCount = voiceprints.find(
            (voiceprint) => voiceprint.id === profile.voiceprintRef,
        )?.sampleCount;
        const updatedAt = formatTimestamp(profile.updatedAt, isZh);
        const count = profile.assignmentCount;

        return [
            profile.voiceprintRef
                ? isZh
                    ? "声纹已就绪"
                    : "Voiceprint ready"
                : isZh
                  ? "仅显示名 · 还没有声纹样本"
                  : "Name only · no voiceprint sample yet",
            sampleCount
                ? isZh
                    ? `${sampleCount} 个样本`
                    : `${sampleCount} sample${sampleCount === 1 ? "" : "s"}`
                : null,
            isZh
                ? `出现在 ${count} 条录音`
                : `Used in ${count} recording${count === 1 ? "" : "s"}`,
            updatedAt
                ? isZh
                    ? `更新于 ${updatedAt}`
                    : `Updated ${updatedAt}`
                : null,
        ]
            .filter(Boolean)
            .join(" · ");
    };

    const describeVoiceprint = (voiceprint: RemoteVoiceprint) => {
        const updatedAt = formatTimestamp(voiceprint.updatedAt, isZh);
        const createdAt = formatTimestamp(voiceprint.createdAt, isZh);
        const samples = voiceprint.sampleCount;

        return [
            voiceprint.id,
            samples
                ? isZh
                    ? `${samples} 个样本`
                    : `${samples} sample${samples === 1 ? "" : "s"}`
                : null,
            updatedAt
                ? isZh
                    ? `更新于 ${updatedAt}`
                    : `Updated ${updatedAt}`
                : createdAt
                  ? isZh
                      ? `创建于 ${createdAt}`
                      : `Created ${createdAt}`
                  : null,
        ]
            .filter(Boolean)
            .join(" · ");
    };

    const refreshButton = (loading: boolean, onRefresh: () => void) => (
        <SettingsActionButton
            className="flex-none [&_svg]:size-3.5"
            aria-busy={loading}
            disabled={loading}
            onClick={onRefresh}
        >
            <RefreshCw
                aria-hidden="true"
                data-icon="inline-start"
                data-icon-state={loading ? "loading" : undefined}
            />
            {isZh ? "刷新" : "Refresh"}
        </SettingsActionButton>
    );

    return (
        <section aria-label={isZh ? "说话人设置" : "Speaker settings"}>
            <SettingsGroup
                busy={isProfilesLoading}
                description={
                    isZh
                        ? "VoScript 会用这里的声纹做跨录音的说话人比对。删除档案不会影响已存在的转写，但下一次转写时它就不会被自动识别了。"
                        : "VoScript compares these voiceprints across recordings. Deleting a profile keeps existing transcripts, but the speaker is no longer recognized in the next transcription."
                }
                headingId="saved-speakers-heading"
                title={isZh ? "说话人档案" : "Speaker Profiles"}
                trailing={refreshButton(
                    isProfilesLoading,
                    () => void refreshProfiles(),
                )}
            >
                <SettingsRow
                    wide
                    controlId="new-speaker-name"
                    description={
                        isZh
                            ? "输入说话人名称后即可添加。"
                            : "Enter a speaker name to add a speaker."
                    }
                    label={isZh ? "说话人名称" : "Speaker name"}
                >
                    <Input
                        id="new-speaker-name"
                        aria-describedby="new-speaker-name-description"
                        className="h-[30px] px-2.5 text-xs sm:w-60 md:text-xs"
                        disabled={isCreatingSpeakerProfile}
                        placeholder={isZh ? "例如：Alex" : "e.g. Alex"}
                        value={newName}
                        onChange={(event) => setNewName(event.target.value)}
                    />
                    <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="h-[30px] rounded-[7px] px-2.5 text-xs"
                        aria-busy={isCreatingSpeakerProfile}
                        aria-describedby="new-speaker-name-description"
                        disabled={isCreateSpeakerDisabled}
                        onClick={handleCreate}
                    >
                        {isZh ? "添加说话人" : "Add Speaker"}
                    </Button>
                </SettingsRow>

                {failedSpeakerProfileOperation ? (
                    <RegistryNotice
                        tone="danger"
                        action={
                            <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                onClick={() =>
                                    void handleRetrySpeakerProfileOperation()
                                }
                                disabled={isRetryingSpeakerProfileOperation}
                                aria-busy={isRetryingSpeakerProfileOperation}
                                aria-label={
                                    isZh
                                        ? "重试说话人档案更新"
                                        : "Retry speaker profile update"
                                }
                            >
                                {retryLabel}
                            </Button>
                        }
                    >
                        {isZh
                            ? "说话人档案已保存，但仍需完成更新。"
                            : "The speaker profile was saved, but it still needs to finish updating."}
                    </RegistryNotice>
                ) : null}

                {isProfilesLoading && profiles.length === 0 ? (
                    <RegistrySkeleton
                        label={
                            isZh
                                ? "正在加载说话人档案"
                                : "Loading speaker profiles"
                        }
                    />
                ) : profilesError ? (
                    <RegistryError
                        message={profilesError}
                        onRetry={() => void refreshProfiles()}
                        retryLabel={retryLabel}
                        title={
                            isZh
                                ? "未能读取说话人档案"
                                : "Speaker profiles could not be read"
                        }
                    />
                ) : profiles.length === 0 ? (
                    <RegistryEmpty
                        hint={
                            isZh
                                ? "在「说话人审阅」里给一段语音命名，或在上面直接添加，就会出现在这里。"
                                : "Name a speaker while reviewing a recording, or add one above, and it appears here."
                        }
                        title={
                            isZh
                                ? "还没有保存的说话人"
                                : "No saved speakers yet"
                        }
                    />
                ) : (
                    <ul
                        className="flex list-none flex-col gap-2 p-0"
                        aria-label={isZh ? "已保存的说话人" : "Saved speakers"}
                    >
                        {profiles.map((profile) => (
                            <RegistryRow
                                key={profile.id}
                                busy={localSavingId === profile.id}
                                detail={describeProfile(profile)}
                                disabled={localSavingId !== null}
                                inputId={`speaker-profile-${profile.id}-name`}
                                labels={{
                                    ...rowLabels,
                                    deleteName: isZh
                                        ? `删除说话人 ${profile.displayName}`
                                        : `Delete speaker ${profile.displayName}`,
                                    name: isZh
                                        ? `说话人名称：${profile.displayName}`
                                        : `Speaker profile name: ${profile.displayName}`,
                                    renameName: isZh
                                        ? `重命名说话人 ${profile.displayName}`
                                        : `Rename speaker ${profile.displayName}`,
                                }}
                                linked={Boolean(profile.voiceprintRef)}
                                name={profile.displayName}
                                onDelete={() => void handleDelete(profile)}
                                onRename={(name) => handleUpdate(profile, name)}
                                pill={
                                    profile.voiceprintRef
                                        ? isZh
                                            ? "声纹已就绪"
                                            : "Voiceprint ready"
                                        : isZh
                                          ? "无声纹"
                                          : "No voiceprint"
                                }
                            />
                        ))}
                    </ul>
                )}
            </SettingsGroup>

            <SettingsGroup
                busy={isVoiceprintsLoading}
                description={
                    isZh
                        ? "查看已连接服务中的声纹。重命名和删除只影响声纹库，不会修改本地录音。"
                        : "View voiceprints from the connected service. Rename and delete actions affect the voiceprint library only and do not change local recordings."
                }
                headingId="voiceprints-heading"
                title={isZh ? "声纹库" : "Voiceprints"}
                trailing={refreshButton(
                    isVoiceprintsLoading,
                    () => void refreshVoiceprints(),
                )}
            >
                <div className="pt-3">
                    {isVoiceprintsLoading && voiceprints.length === 0 ? (
                        <RegistrySkeleton
                            label={
                                isZh ? "正在加载声纹库" : "Loading voiceprints"
                            }
                        />
                    ) : voiceprintsError ? (
                        <RegistryError
                            message={voiceprintsError}
                            onRetry={() => void refreshVoiceprints()}
                            retryLabel={retryLabel}
                            title={
                                isZh
                                    ? "未能读取声纹库"
                                    : "Voiceprints could not be read"
                            }
                        />
                    ) : !voiceprintsAvailable ? (
                        <RegistryNotice>
                            {localizeVoScriptMessage(
                                voiceprintsReason ||
                                    "Configure a private transcription service URL to browse remote voiceprints.",
                                isZh,
                            )}
                        </RegistryNotice>
                    ) : voiceprints.length === 0 ? (
                        <RegistryEmpty
                            hint={
                                isZh
                                    ? "完成一次带声纹的转录后，远端声纹会显示在这里。"
                                    : "Remote voiceprints will appear here after a voiceprint-enabled transcription."
                            }
                            title={
                                isZh
                                    ? "没有找到远端声纹"
                                    : "No remote voiceprints found"
                            }
                        />
                    ) : (
                        <ul
                            className="flex list-none flex-col gap-2 p-0"
                            aria-label={
                                isZh ? "远端声纹" : "Remote voiceprints"
                            }
                        >
                            {voiceprints.map((voiceprint) => (
                                <RegistryRow
                                    key={voiceprint.id}
                                    busy={voiceprintSavingId === voiceprint.id}
                                    detail={describeVoiceprint(voiceprint)}
                                    disabled={voiceprintSavingId !== null}
                                    inputId={`voiceprint-${voiceprint.id}`}
                                    labels={{
                                        ...rowLabels,
                                        deleteName: isZh
                                            ? `删除声纹 ${voiceprint.displayName}`
                                            : `Delete voiceprint ${voiceprint.displayName}`,
                                        name: isZh
                                            ? `声纹名称：${voiceprint.displayName}`
                                            : `Voiceprint name: ${voiceprint.displayName}`,
                                        renameName: isZh
                                            ? `重命名声纹 ${voiceprint.displayName}`
                                            : `Rename voiceprint ${voiceprint.displayName}`,
                                    }}
                                    linked
                                    name={voiceprint.displayName}
                                    onDelete={() =>
                                        void handleDeleteVoiceprint(voiceprint)
                                    }
                                    onRename={(name) =>
                                        handleRenameVoiceprint(voiceprint, name)
                                    }
                                    pill={isZh ? "远端声纹" : "Remote"}
                                />
                            ))}
                        </ul>
                    )}
                </div>
            </SettingsGroup>
        </section>
    );
}
