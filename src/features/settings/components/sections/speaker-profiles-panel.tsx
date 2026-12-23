"use client";

import { RefreshCw } from "lucide-react";
import { SettingsButton } from "@/components/business/settings-actions";
import { SettingsSection } from "@/components/business/settings-pane";
import {
    getSpeakerRenameId,
    SpeakerProfileList,
    SpeakerProfileRow,
} from "@/components/business/speaker-profile-row";
import { useLanguage } from "@/components/language-provider";
import { Banner } from "@/components/ui/banner";
import { FieldRow } from "@/components/ui/field-row";
import { Input } from "@/components/ui/input";
import { useSettingsSectionBusy } from "@/features/settings/components/settings-busy-context";
import {
    getNextId,
    useFocusAfterSave,
} from "@/features/settings/use-focus-after-save";
import {
    type SpeakerProfile,
    useSpeakerProfiles,
} from "@/features/settings/use-speaker-profiles";
import {
    type RemoteVoiceprint,
    useVoiceprints,
} from "@/features/settings/use-voiceprints";
import { localizeVoScriptMessage } from "@/features/settings/voscript-messages";
import { formatDateTime } from "@/lib/format-date";
import { RegistryStates } from "./registry-states";

const NEW_NAME_ID = "new-speaker-name";
const SPEAKERS_HEADING_ID = "saved-speakers-heading";
const VOICEPRINTS_HEADING_ID = "voiceprints-heading";

const getProfileInputId = (id: string) => `speaker-profile-${id}-name`;
const getVoiceprintInputId = (id: string) => `voiceprint-${id}`;

function formatTimestamp(value: string | null, isZh: boolean) {
    if (!value) return null;
    const date = new Date(value);
    return Number.isNaN(date.getTime())
        ? value
        : formatDateTime(date, "absolute", isZh ? "zh-CN" : "en");
}

function describeSamples(count: number | null | undefined, isZh: boolean) {
    if (!count) return null;
    return isZh
        ? `${count} 个样本`
        : `${count} sample${count === 1 ? "" : "s"}`;
}

function describeUpdate(updatedAt: string | null, isZh: boolean) {
    const time = formatTimestamp(updatedAt, isZh);
    if (!time) return null;
    return isZh ? `更新于 ${time}` : `Updated ${time}`;
}

const joinDetails = (...parts: Array<string | null>) =>
    parts.filter(Boolean).join(" · ");

function describeProfile(
    profile: SpeakerProfile,
    voiceprints: RemoteVoiceprint[],
    isZh: boolean,
) {
    const count = profile.assignmentCount;
    return joinDetails(
        profile.voiceprintRef
            ? isZh
                ? "声纹已就绪"
                : "Voiceprint ready"
            : isZh
              ? "仅显示名 · 还没有声纹样本"
              : "Name only · no voiceprint sample yet",
        describeSamples(
            voiceprints.find(
                (voiceprint) => voiceprint.id === profile.voiceprintRef,
            )?.sampleCount,
            isZh,
        ),
        isZh
            ? `出现在 ${count} 条录音`
            : `Used in ${count} recording${count === 1 ? "" : "s"}`,
    );
}

function describeVoiceprint(voiceprint: RemoteVoiceprint, isZh: boolean) {
    const createdAt = formatTimestamp(voiceprint.createdAt, isZh);
    return joinDetails(
        voiceprint.id,
        describeSamples(voiceprint.sampleCount, isZh),
        describeUpdate(voiceprint.updatedAt, isZh) ??
            (createdAt
                ? isZh
                    ? `创建于 ${createdAt}`
                    : `Created ${createdAt}`
                : null),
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
    const speakers = useSpeakerProfiles();
    const library = useVoiceprints(connectionRevision);
    const isCreating = speakers.savingId === "new";
    const isSaving = speakers.savingId !== null || library.savingId !== null;
    const focusAfterSave = useFocusAfterSave(isSaving);

    // Closing the dialog now would hide whether the change was stored.
    useSettingsSectionBusy("speaker-profiles", isSaving);

    const addSpeaker = async () => {
        if (await speakers.createProfile()) focusAfterSave([NEW_NAME_ID]);
    };

    // The next row may be open for renaming, with its field instead of the
    // button.
    const getRowTargets = (inputId: string) => [
        getSpeakerRenameId(inputId),
        inputId,
    ];

    const deleteSpeaker = async (profile: SpeakerProfile) => {
        const next = getNextId(speakers.profiles, profile.id);
        if (!(await speakers.deleteProfile(profile))) return;
        focusAfterSave([
            ...(next ? getRowTargets(getProfileInputId(next)) : []),
            SPEAKERS_HEADING_ID,
        ]);
    };

    const deleteVoiceprint = async (voiceprint: RemoteVoiceprint) => {
        const next = getNextId(library.voiceprints, voiceprint.id);
        if (!(await library.deleteVoiceprint(voiceprint))) return;
        focusAfterSave([
            ...(next ? getRowTargets(getVoiceprintInputId(next)) : []),
            VOICEPRINTS_HEADING_ID,
        ]);
    };

    const retryLabel = isZh ? "重试" : "Retry";
    const rowLabels = {
        cancel: isZh ? "取消" : "Cancel",
        delete: isZh ? "删除" : "Delete",
        rename: isZh ? "重命名" : "Rename",
        save: isZh ? "保存" : "Save",
    };
    const refreshButton = (loading: boolean, onRefresh: () => void) => (
        <SettingsButton
            aria-busy={loading}
            disabled={loading}
            onClick={onRefresh}
        >
            <RefreshCw aria-hidden="true" />
            {isZh ? "刷新" : "Refresh"}
        </SettingsButton>
    );

    return (
        <section aria-label={isZh ? "说话人设置" : "Speaker settings"}>
            <SettingsSection
                aria-busy={speakers.isLoading}
                description={
                    isZh
                        ? "VoScript 会用这里的声纹做跨录音的说话人比对。删除档案不会影响已存在的转写，但下一次转写时它就不会被自动识别了。"
                        : "VoScript compares these voiceprints across recordings. Deleting a profile keeps existing transcripts, but the speaker is no longer recognized in the next transcription."
                }
                headingId={SPEAKERS_HEADING_ID}
                title={isZh ? "说话人档案" : "Speaker Profiles"}
                trailing={refreshButton(
                    speakers.isLoading,
                    () => void speakers.refreshProfiles(),
                )}
            >
                <div>
                    <FieldRow
                        description={
                            isZh
                                ? "输入说话人名称后即可添加。"
                                : "Enter a speaker name to add a speaker."
                        }
                        descriptionId="new-speaker-name-description"
                        htmlFor={NEW_NAME_ID}
                        name={isZh ? "说话人名称" : "Speaker name"}
                        variant="setting"
                    >
                        <Input
                            id={NEW_NAME_ID}
                            aria-describedby="new-speaker-name-description"
                            className="w-60"
                            disabled={isCreating}
                            placeholder={isZh ? "例如：Alex" : "e.g. Alex"}
                            value={speakers.newName}
                            onChange={(event) =>
                                speakers.setNewName(event.target.value)
                            }
                        />
                        <SettingsButton
                            aria-describedby="new-speaker-name-description"
                            busy={isCreating}
                            disabled={
                                isCreating ||
                                speakers.newName.trim().length === 0
                            }
                            onClick={() => void addSpeaker()}
                            variant="glass"
                        >
                            {isZh ? "添加说话人" : "Add Speaker"}
                        </SettingsButton>
                    </FieldRow>
                </div>

                {speakers.failedOperation ? (
                    <Banner
                        actions={
                            <SettingsButton
                                aria-label={
                                    isZh
                                        ? "重试说话人档案更新"
                                        : "Retry speaker profile update"
                                }
                                busy={speakers.isRetrying}
                                disabled={speakers.isRetrying}
                                onClick={() =>
                                    void speakers.retryFailedOperation()
                                }
                            >
                                {retryLabel}
                            </SettingsButton>
                        }
                        className="mb-2"
                        role="alert"
                        title={
                            isZh
                                ? "说话人档案已保存，但仍需完成更新。"
                                : "The speaker profile was saved, but it still needs to finish updating."
                        }
                        tone="err"
                        variant="notice"
                    />
                ) : null}

                <RegistryStates
                    emptyHint={
                        isZh
                            ? "在「说话人审阅」里给一段语音命名，或在上面直接添加，就会出现在这里。"
                            : "Name a speaker while reviewing a recording, or add one above, and it appears here."
                    }
                    emptyTitle={
                        isZh ? "还没有保存的说话人" : "No saved speakers yet"
                    }
                    error={speakers.loadError}
                    errorTitle={
                        isZh
                            ? "未能读取说话人档案"
                            : "Speaker profiles could not be read"
                    }
                    isEmpty={speakers.profiles.length === 0}
                    isLoading={speakers.isLoading}
                    loadingLabel={
                        isZh ? "正在加载说话人档案" : "Loading speaker profiles"
                    }
                    onRetry={() => void speakers.refreshProfiles()}
                    retryLabel={retryLabel}
                >
                    <SpeakerProfileList
                        aria-label={isZh ? "已保存的说话人" : "Saved speakers"}
                    >
                        {speakers.profiles.map((profile) => {
                            const name = profile.displayName;
                            return (
                                <SpeakerProfileRow
                                    key={profile.id}
                                    busy={speakers.savingId === profile.id}
                                    detail={describeProfile(
                                        profile,
                                        library.voiceprints,
                                        isZh,
                                    )}
                                    disabled={speakers.savingId !== null}
                                    inputId={getProfileInputId(profile.id)}
                                    labels={{
                                        ...rowLabels,
                                        deleteName: isZh
                                            ? `删除说话人 ${name}`
                                            : `Delete speaker ${name}`,
                                        name: isZh
                                            ? `说话人名称：${name}`
                                            : `Speaker profile name: ${name}`,
                                        renameName: isZh
                                            ? `重命名说话人 ${name}`
                                            : `Rename speaker ${name}`,
                                    }}
                                    linked={Boolean(profile.voiceprintRef)}
                                    name={name}
                                    onDelete={() => void deleteSpeaker(profile)}
                                    onRename={(next) =>
                                        speakers.renameProfile(profile, next)
                                    }
                                    status={
                                        profile.voiceprintRef
                                            ? isZh
                                                ? "声纹已就绪"
                                                : "Voiceprint ready"
                                            : isZh
                                              ? "无声纹"
                                              : "No voiceprint"
                                    }
                                />
                            );
                        })}
                    </SpeakerProfileList>
                </RegistryStates>
            </SettingsSection>

            <SettingsSection
                aria-busy={library.isLoading}
                description={
                    isZh
                        ? "查看已连接服务中的声纹。重命名和删除只影响声纹库，不会修改本地录音。"
                        : "View voiceprints from the connected service. Rename and delete actions affect the voiceprint library only and do not change local recordings."
                }
                headingId={VOICEPRINTS_HEADING_ID}
                title={isZh ? "声纹库" : "Voiceprints"}
                trailing={refreshButton(
                    library.isLoading,
                    () => void library.refreshVoiceprints(),
                )}
            >
                <div className="pt-3">
                    {!library.isLoading &&
                    !library.loadError &&
                    !library.isAvailable ? (
                        <Banner
                            role="status"
                            title={localizeVoScriptMessage(
                                library.unavailableReason ||
                                    "Configure a private transcription service URL to browse remote voiceprints.",
                                isZh,
                            )}
                            variant="notice"
                        />
                    ) : (
                        <RegistryStates
                            emptyHint={
                                isZh
                                    ? "完成一次带声纹的转录后，远端声纹会显示在这里。"
                                    : "Remote voiceprints will appear here after a voiceprint-enabled transcription."
                            }
                            emptyTitle={
                                isZh
                                    ? "没有找到远端声纹"
                                    : "No remote voiceprints found"
                            }
                            error={library.loadError}
                            errorTitle={
                                isZh
                                    ? "未能读取声纹库"
                                    : "Voiceprints could not be read"
                            }
                            isEmpty={library.voiceprints.length === 0}
                            isLoading={library.isLoading}
                            loadingLabel={
                                isZh ? "正在加载声纹库" : "Loading voiceprints"
                            }
                            onRetry={() => void library.refreshVoiceprints()}
                            retryLabel={retryLabel}
                        >
                            <SpeakerProfileList
                                aria-label={
                                    isZh ? "远端声纹" : "Remote voiceprints"
                                }
                            >
                                {library.voiceprints.map((voiceprint) => {
                                    const name = voiceprint.displayName;
                                    return (
                                        <SpeakerProfileRow
                                            key={voiceprint.id}
                                            busy={
                                                library.savingId ===
                                                voiceprint.id
                                            }
                                            detail={describeVoiceprint(
                                                voiceprint,
                                                isZh,
                                            )}
                                            disabled={library.savingId !== null}
                                            inputId={getVoiceprintInputId(
                                                voiceprint.id,
                                            )}
                                            labels={{
                                                ...rowLabels,
                                                deleteName: isZh
                                                    ? `删除声纹 ${name}`
                                                    : `Delete voiceprint ${name}`,
                                                name: isZh
                                                    ? `声纹名称：${name}`
                                                    : `Voiceprint name: ${name}`,
                                                renameName: isZh
                                                    ? `重命名声纹 ${name}`
                                                    : `Rename voiceprint ${name}`,
                                            }}
                                            linked
                                            name={name}
                                            onDelete={() =>
                                                void deleteVoiceprint(
                                                    voiceprint,
                                                )
                                            }
                                            onRename={(next) =>
                                                library.renameVoiceprint(
                                                    voiceprint,
                                                    next,
                                                )
                                            }
                                            status={
                                                isZh ? "远端声纹" : "Remote"
                                            }
                                        />
                                    );
                                })}
                            </SpeakerProfileList>
                        </RegistryStates>
                    )}
                </div>
            </SettingsSection>
        </section>
    );
}
