import { Check, X } from "lucide-react";
import { useState } from "react";
import { useLanguage } from "@/components/language-provider";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { IconButton } from "@/components/ui/icon-button";
import {
    Popover,
    PopoverContent,
    PopoverTrigger,
} from "@/components/ui/popover";
import type { SpeakerMergeCandidate } from "@/services/speaker-review";
import styles from "./speaker-merge-popover.module.css";

/** Pairs of speakers that look like the same person, each merged on request. */
export function SpeakerMergePopover({
    candidates,
    busy,
    onMerge,
    onOpenChange,
    open: openFromProps,
}: {
    candidates: SpeakerMergeCandidate[];
    busy: boolean;
    /** Leave both out to let the popover keep its own state. */
    onOpenChange?: (open: boolean) => void;
    open?: boolean;
    onMerge: (candidate: SpeakerMergeCandidate) => void;
}) {
    const { t } = useLanguage();
    const [ownOpen, setOwnOpen] = useState(false);
    const open = openFromProps ?? ownOpen;
    const setOpen = onOpenChange ?? setOwnOpen;

    return (
        <Popover open={open} onOpenChange={setOpen}>
            <PopoverTrigger asChild>
                <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    data-control="speaker-merge"
                >
                    {t("speakerReview.merge")}
                </Button>
            </PopoverTrigger>
            <PopoverContent
                align="end"
                className="w-80"
                padding="none"
                aria-label={t("speakerReview.mergeTitle")}
                data-panel="speaker-merge"
            >
                <header className={styles.head}>
                    <h4 className={styles.title}>
                        {t("speakerReview.mergeTitle")}
                    </h4>
                    <IconButton
                        type="button"
                        size="close"
                        aria-label={t("speakerReview.close")}
                        data-control="speaker-merge-close"
                        onClick={() => setOpen(false)}
                    >
                        <X aria-hidden="true" />
                    </IconButton>
                </header>
                {candidates.length > 0 ? (
                    <ul className={styles.list}>
                        {candidates.map((candidate) => (
                            <li
                                key={candidate.id}
                                className={styles.row}
                                data-item="speaker-merge-candidate"
                            >
                                <div className="min-w-0 flex-1">
                                    <div className={styles.pair}>
                                        {t("speakerReview.mergePair", {
                                            source: candidate.source.name,
                                            target:
                                                candidate.target.name ===
                                                candidate.name
                                                    ? candidate.name
                                                    : `${candidate.target.name} · ${candidate.name}`,
                                        })}
                                    </div>
                                    <div className={styles.reason}>
                                        {t("speakerReview.mergeReason", {
                                            source: candidate.source
                                                .segmentCount,
                                            target: candidate.target
                                                .segmentCount,
                                        })}
                                    </div>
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
                    <EmptyState
                        description={t("speakerReview.mergeEmptyDescription")}
                        icon={<Check />}
                        title={t("speakerReview.mergeEmptyTitle")}
                    />
                )}
            </PopoverContent>
        </Popover>
    );
}
