"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { useLanguage } from "@/components/language-provider";
import { useConfirmDialog } from "@/components/ui/confirm-dialog";
import { readableMessage } from "@/features/settings/localized-message";
import {
    type FailedSpeakerProfileOperation,
    readCommittedWriteFollowupFailure,
} from "@/features/settings/speaker-profile-retry";
import { localizeVoScriptMessage } from "@/features/settings/voscript-messages";

export interface SpeakerProfile {
    id: string;
    displayName: string;
    voiceprintRef: string | null;
    createdAt: string;
    updatedAt: string;
    assignmentCount: number;
}

/** Saved speakers of this device: loading, adding, renaming and deleting. */
export function useSpeakerProfiles() {
    const { language } = useLanguage();
    const isZh = language === "zh-CN";
    const confirm = useConfirmDialog();
    const [profiles, setProfiles] = useState<SpeakerProfile[]>([]);
    const [isLoading, setIsLoading] = useState(true);
    const [loadError, setLoadError] = useState<string | null>(null);
    /** Profile being saved, or "new" while one is added. */
    const [savingId, setSavingId] = useState<string | null>(null);
    const [newName, setNewName] = useState("");
    const [failedOperation, setFailedOperation] =
        useState<FailedSpeakerProfileOperation | null>(null);
    const [isRetrying, setIsRetrying] = useState(false);
    const latestLoadRef = useRef(0);

    const readError = useCallback(
        (message: unknown, en: string, zh: string) =>
            readableMessage(
                typeof message === "string"
                    ? localizeVoScriptMessage(message, isZh)
                    : null,
                { en, zh },
                isZh,
            ),
        [isZh],
    );

    const refreshProfiles = useCallback(async () => {
        latestLoadRef.current += 1;
        const loadId = latestLoadRef.current;
        const isStale = () => latestLoadRef.current !== loadId;
        setIsLoading(true);
        setLoadError(null);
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
                setLoadError(message);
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
            setLoadError(message);
            toast.error(message);
        } finally {
            if (!isStale()) setIsLoading(false);
        }
    }, [isZh]);

    useEffect(() => {
        void refreshProfiles();
    }, [refreshProfiles]);

    const retryFailedOperation = useCallback(async () => {
        if (!failedOperation || isRetrying) {
            return;
        }

        setIsRetrying(true);
        try {
            const response = await fetch("/api/speakers/profiles/retry", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(failedOperation.retry),
            });
            const data = await response.json();
            if (!response.ok) {
                const retryFailure = readCommittedWriteFollowupFailure(data);
                if (
                    retryFailure &&
                    retryFailure.mutation === failedOperation.mutation
                ) {
                    setFailedOperation(retryFailure);
                } else {
                    setFailedOperation(null);
                }
                toast.error(
                    readError(
                        data.error,
                        "Speaker profile update is still incomplete",
                        "说话人档案更新仍未完成",
                    ),
                );
                return;
            }

            setFailedOperation(null);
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
            setIsRetrying(false);
        }
    }, [failedOperation, isRetrying, isZh, readError, refreshProfiles]);

    /** Resolves to whether the speaker was added. */
    const createProfile = useCallback(async () => {
        const displayName = newName.trim();
        if (!displayName) {
            toast.error(
                isZh ? "必须填写说话人名称" : "Speaker name is required",
            );
            return false;
        }

        setSavingId("new");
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
                    setFailedOperation(retryFailure);
                    setNewName("");
                    await refreshProfiles();
                    toast.error(
                        isZh
                            ? "说话人档案已创建，但更新尚未完成"
                            : "Speaker profile was created, but its update is incomplete",
                    );
                    return true;
                }
                toast.error(
                    readError(
                        data.error,
                        "Failed to create speaker profile",
                        "创建说话人档案失败",
                    ),
                );
                return false;
            }

            setNewName("");
            await refreshProfiles();
            toast.success(
                isZh ? "说话人档案已创建" : "Speaker profile created",
            );
            return true;
        } catch {
            toast.error(
                isZh
                    ? "创建说话人档案失败"
                    : "Failed to create speaker profile",
            );
            return false;
        } finally {
            setSavingId(null);
        }
    }, [isZh, readError, newName, refreshProfiles]);

    const renameProfile = useCallback(
        async (profile: SpeakerProfile, name: string) => {
            const displayName = name.trim();
            if (!displayName) {
                toast.error(
                    isZh ? "必须填写说话人名称" : "Speaker name is required",
                );
                return false;
            }

            setSavingId(profile.id);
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
                        setFailedOperation(retryFailure);
                        await refreshProfiles();
                        toast.error(
                            isZh
                                ? "说话人档案已更新，但更新尚未完成"
                                : "Speaker profile was updated, but its update is incomplete",
                        );
                        return true;
                    }
                    toast.error(
                        readError(
                            data.error,
                            "Failed to update speaker profile",
                            "更新说话人档案失败",
                        ),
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
                setSavingId(null);
            }
        },
        [isZh, readError, refreshProfiles],
    );

    /** Resolves to whether the speaker is gone. */
    const deleteProfile = useCallback(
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
                return false;
            }

            setSavingId(profile.id);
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
                        setFailedOperation(retryFailure);
                        await refreshProfiles();
                        toast.error(
                            isZh
                                ? "说话人档案已删除，但更新尚未完成"
                                : "Speaker profile was deleted, but its update is incomplete",
                        );
                        return true;
                    }
                    toast.error(
                        readError(
                            data.error,
                            "Failed to delete speaker profile",
                            "删除说话人档案失败",
                        ),
                    );
                    return false;
                }
                await refreshProfiles();
                toast.success(
                    isZh ? "说话人档案已删除" : "Speaker profile deleted",
                );
                return true;
            } catch {
                toast.error(
                    isZh
                        ? "删除说话人档案失败"
                        : "Failed to delete speaker profile",
                );
                return false;
            } finally {
                setSavingId(null);
            }
        },
        [confirm, isZh, readError, refreshProfiles],
    );

    return {
        createProfile,
        deleteProfile,
        failedOperation,
        isLoading,
        isRetrying,
        loadError,
        newName,
        profiles,
        refreshProfiles,
        renameProfile,
        retryFailedOperation,
        savingId,
        setNewName,
    };
}
