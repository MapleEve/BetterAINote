import { UserRoundPlus } from "lucide-react";
import { useState } from "react";
import { useLanguage } from "@/components/language-provider";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { SpeakerSaveRequest } from "@/hooks/use-speaker-review";
import {
    findProfileByName,
    formatSpeakerDuration,
    type SpeakerGroup,
    type SpeakerReviewProfile,
} from "@/services/speaker-review";
import styles from "./speaker-create-form.module.css";
import { VoiceprintBadge } from "./speaker-row";

/** Names a new saved speaker and says what will be linked to it. */
export function SpeakerCreateForm({
    defaultName = "",
    group,
    profiles,
    canEnrollVoiceprint,
    onCancel,
    onSave,
}: {
    defaultName?: string;
    group: SpeakerGroup;
    profiles: SpeakerReviewProfile[];
    canEnrollVoiceprint: boolean;
    onCancel: () => void;
    onSave: (request: SpeakerSaveRequest) => void;
}) {
    const { t } = useLanguage();
    const [draft, setDraft] = useState(defaultName);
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
            <div className={styles.row}>
                <label className={styles.label} htmlFor="speaker-profile-name">
                    {t("speakerReview.createProfileName")}
                </label>
                <Input
                    variant="sans"
                    id="speaker-profile-name"
                    maxLength={100}
                    value={draft}
                    placeholder={t(
                        "speakerReview.createProfileNamePlaceholder",
                    )}
                    autoComplete="off"
                    autoFocus
                    data-control="speaker-profile-name"
                    onChange={(event) => setDraft(event.target.value)}
                />
            </div>
            <div className={styles.row}>
                <span className={styles.label}>
                    {t("speakerReview.createProfileVoiceprint")}
                </span>
                <VoiceprintBadge
                    className="justify-self-start"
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
            <div className={styles.note}>
                {t(
                    existing
                        ? "speakerReview.createProfileReuses"
                        : "speakerReview.createProfileLinks",
                    { count: group.segmentCount },
                )}
            </div>
            <div className="flex justify-end gap-2">
                <Button
                    type="button"
                    size="sm"
                    variant="ghost"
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
