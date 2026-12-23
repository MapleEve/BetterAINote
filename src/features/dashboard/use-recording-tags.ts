"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { Translator } from "@/features/dashboard/translator";
import type { RecordingTag } from "@/lib/recording-tags";

/** The tag catalog as the tag manager of the open recording edits it. */
export function useRecordingTags({
    managerOpen,
    applyTagCatalog,
    t,
}: {
    managerOpen: boolean;
    applyTagCatalog: (catalog: RecordingTag[], removedTag: boolean) => void;
    t: Translator;
}) {
    const [availableTags, setAvailableTags] = useState<RecordingTag[]>([]);
    const [loadError, setLoadError] = useState("");
    const availableTagsRef = useRef(availableTags);
    availableTagsRef.current = availableTags;

    const changeCatalog = useCallback(
        (catalog: RecordingTag[]) => {
            const removedTag = availableTagsRef.current.some(
                (tag) => !catalog.some((next) => next.id === tag.id),
            );
            availableTagsRef.current = catalog;
            setAvailableTags(catalog);
            applyTagCatalog(catalog, removedTag);
        },
        [applyTagCatalog],
    );

    useEffect(() => {
        if (!managerOpen) return;
        let active = true;
        fetch("/api/recording-tags", { cache: "no-store" })
            .then((response) => {
                if (!response.ok) throw new Error("Failed to load tags");
                return response.json();
            })
            .then((data: { tags?: RecordingTag[] }) => {
                if (!active) return;
                setAvailableTags(data.tags ?? []);
                setLoadError("");
            })
            .catch(() => {
                if (active) {
                    setLoadError(t("recordingDetail.tagLoadFailed"));
                }
            });
        return () => {
            active = false;
        };
    }, [managerOpen, t]);

    return { availableTags, loadError: loadError || null, changeCatalog };
}
