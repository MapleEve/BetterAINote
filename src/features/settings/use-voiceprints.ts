"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { useLanguage } from "@/components/language-provider";
import { useConfirmDialog } from "@/components/ui/confirm-dialog";
import { readableMessage } from "@/features/settings/localized-message";
import { localizeVoScriptMessage } from "@/features/settings/voscript-messages";

export interface RemoteVoiceprint {
    id: string;
    displayName: string;
    sampleCount?: number | null;
    createdAt: string | null;
    updatedAt: string | null;
}

/** Voiceprints kept by the connected service. */
export function useVoiceprints(connectionRevision: number) {
    const { language } = useLanguage();
    const isZh = language === "zh-CN";
    const confirm = useConfirmDialog();
    const [voiceprints, setVoiceprints] = useState<RemoteVoiceprint[]>([]);
    const [isLoading, setIsLoading] = useState(true);
    const [loadError, setLoadError] = useState<string | null>(null);
    const [isAvailable, setAvailable] = useState(false);
    const [unavailableReason, setUnavailableReason] = useState<string | null>(
        null,
    );
    const [savingId, setSavingId] = useState<string | null>(null);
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

    const refreshVoiceprints = useCallback(async () => {
        latestLoadRef.current += 1;
        const loadId = latestLoadRef.current;
        const isStale = () => latestLoadRef.current !== loadId;
        const showError = (message: string) => {
            const localized = localizeVoScriptMessage(message, isZh);
            setVoiceprints([]);
            setAvailable(false);
            setUnavailableReason(null);
            setLoadError(localized);
            toast.error(localized);
        };
        setIsLoading(true);
        setLoadError(null);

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
            setAvailable(Boolean(data.available));
            setUnavailableReason(
                typeof data.reason === "string" ? data.reason : null,
            );
        } catch {
            if (!isStale()) showError("Failed to fetch remote voiceprints");
        } finally {
            if (!isStale()) setIsLoading(false);
        }
    }, [isZh]);

    // biome-ignore lint/correctness/useExhaustiveDependencies: A saved connection changes which service answers, so its voiceprints are read again.
    useEffect(() => {
        setVoiceprints([]);
        void refreshVoiceprints();
    }, [connectionRevision, refreshVoiceprints]);

    const renameVoiceprint = useCallback(
        async (voiceprint: RemoteVoiceprint, name: string) => {
            const displayName = name.trim();
            if (!displayName) {
                toast.error(
                    isZh ? "必须填写声纹名称" : "Voiceprint name is required",
                );
                return false;
            }

            setSavingId(voiceprint.id);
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
                        readError(
                            data.error,
                            "Failed to rename remote voiceprint",
                            "重命名远端声纹失败",
                        ),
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
                setSavingId(null);
            }
        },
        [isZh, readError, refreshVoiceprints],
    );

    /** Resolves to whether the voiceprint is gone. */
    const deleteVoiceprint = useCallback(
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
                return false;
            }

            setSavingId(voiceprint.id);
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
                        readError(
                            data.error,
                            "Failed to delete remote voiceprint",
                            "删除远端声纹失败",
                        ),
                    );
                    return false;
                }

                await refreshVoiceprints();
                toast.success(
                    isZh ? "远端声纹已删除" : "Remote voiceprint deleted",
                );
                return true;
            } catch {
                toast.error(
                    isZh
                        ? "删除远端声纹失败"
                        : "Failed to delete remote voiceprint",
                );
                return false;
            } finally {
                setSavingId(null);
            }
        },
        [confirm, isZh, readError, refreshVoiceprints],
    );

    return {
        deleteVoiceprint,
        isAvailable,
        isLoading,
        loadError,
        refreshVoiceprints,
        renameVoiceprint,
        savingId,
        unavailableReason,
        voiceprints,
    };
}
