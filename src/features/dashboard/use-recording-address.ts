"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
    isRecordingListUrlCurrent,
    readRecordingListUrlState,
    recordingListUrl,
} from "@/features/dashboard/recording-list-url-state";
import { MOBILE_DETAIL_MEDIA_QUERY } from "@/features/dashboard/use-detail-sheet";
import { hasBrowserWindow } from "@/lib/platform/runtime";

/**
 * Where the list stands, as the address says it: page, selected recording and
 * whether its detail is open. A recording the address or a search asks for is
 * kept apart until the list has found it, or found that it is not there.
 */
export function useRecordingAddress(initialRecordingId: string) {
    const [hydrated, setHydrated] = useState(false);
    const [listPage, setListPage] = useState(1);
    const [detailOpen, setDetailOpen] = useState(false);
    const [selectedId, setSelectedId] = useState(initialRecordingId);
    const selectedIdRef = useRef(selectedId);
    selectedIdRef.current = selectedId;
    const firstListedIdRef = useRef("");
    const [requestedRecordingId, setRequestedRecordingId] = useState<
        string | null
    >(null);
    const [missingRequestedRecordingId, setMissingRequestedRecordingId] =
        useState<string | null>(null);
    const requestedRecordingIdRef = useRef<string | null>(null);
    const searchResultRecordingIdRef = useRef<string | null>(null);

    const updateRequestedRecordingId = useCallback(
        (recordingId: string | null) => {
            searchResultRecordingIdRef.current = null;
            requestedRecordingIdRef.current = recordingId;
            setRequestedRecordingId(recordingId);
            setMissingRequestedRecordingId(null);
        },
        [],
    );

    const settleMissingRequestedRecordingId = useCallback(
        (recordingId: string) => {
            requestedRecordingIdRef.current = null;
            setRequestedRecordingId(null);
            setMissingRequestedRecordingId(recordingId);
        },
        [],
    );

    useEffect(() => {
        const urlState = readRecordingListUrlState(window.location.search);
        updateRequestedRecordingId(urlState.recordingId);
        setListPage(urlState.page);
        setDetailOpen(urlState.detailOpen);
        if (urlState.recordingId) {
            setSelectedId(urlState.recordingId);
        }
        setHydrated(true);
    }, [updateRequestedRecordingId]);

    useEffect(() => {
        if (!hydrated) return;

        const handlePopState = () => {
            const urlState = readRecordingListUrlState(window.location.search);
            updateRequestedRecordingId(urlState.recordingId);
            setListPage(urlState.page);
            setDetailOpen(urlState.detailOpen);
            // Without a recording in the URL the list shows its default
            // selection; a phone returns to the row it came from.
            setSelectedId(
                (currentId) =>
                    urlState.recordingId ??
                    (window.matchMedia(MOBILE_DETAIL_MEDIA_QUERY).matches
                        ? currentId
                        : firstListedIdRef.current),
            );
        };

        window.addEventListener("popstate", handlePopState);
        return () => window.removeEventListener("popstate", handlePopState);
    }, [hydrated, updateRequestedRecordingId]);

    // What the list reads and notes without drawing again. Each call reads the
    // value of that moment, and none changes between renders.
    const shownRecordingId = useCallback(() => selectedIdRef.current, []);
    const askedRecordingId = useCallback(
        () => requestedRecordingIdRef.current,
        [],
    );
    /** The first row of the list, where "back" returns to without an address. */
    const noteFirstListed = useCallback((recordingId: string) => {
        firstListedIdRef.current = recordingId;
    }, []);
    /** Whether a search asked for this recording; says so only once. */
    const takeSearchResult = useCallback((recordingId: string) => {
        if (searchResultRecordingIdRef.current !== recordingId) return false;
        searchResultRecordingIdRef.current = null;
        return true;
    }, []);

    function writeHistory(
        next: { detailOpen: boolean; page: number; recordingId: string | null },
        mode: "push" | "replace",
    ) {
        const nextUrl = recordingListUrl({
            currentUrl: window.location.href,
            ...next,
        });
        if (isRecordingListUrlCurrent(window.location.href, nextUrl)) return;
        window.history[mode === "push" ? "pushState" : "replaceState"](
            null,
            "",
            nextUrl,
        );
    }

    function showPage(page: number) {
        setListPage(page);
        updateRequestedRecordingId(null);
        setDetailOpen(false);
        writeHistory({ detailOpen: false, page, recordingId: null }, "push");
    }

    function showRecording(recordingId: string) {
        updateRequestedRecordingId(null);
        setSelectedId(recordingId);
        setDetailOpen(true);
        writeHistory({ detailOpen: true, page: listPage, recordingId }, "push");
    }

    /** A search result can sit on another page: load the page that has it. */
    function locateRecording(recordingId: string) {
        updateRequestedRecordingId(recordingId);
        searchResultRecordingIdRef.current = recordingId;
    }

    function hideDetail() {
        updateRequestedRecordingId(null);
        setDetailOpen(false);
        writeHistory(
            { detailOpen: false, page: listPage, recordingId: null },
            "push",
        );
    }

    return {
        hydrated,
        listPage,
        setListPage,
        detailOpen,
        selectedId,
        setSelectedId,
        shownRecordingId,
        askedRecordingId,
        noteFirstListed,
        takeSearchResult,
        requestedRecordingId,
        missingRequestedRecordingId,
        updateRequestedRecordingId,
        settleMissingRequestedRecordingId,
        showPage,
        showRecording,
        locateRecording,
        hideDetail,
    };
}

/** Writes what the page shows back into the address. */
export function useRecordingAddressSync(
    {
        hydrated,
        listPage,
        detailOpen,
        requestedRecordingId,
        missingRequestedRecordingId,
    }: ReturnType<typeof useRecordingAddress>,
    selectedRecordingId: string | null,
) {
    useEffect(() => {
        if (!hydrated || !hasBrowserWindow()) return;
        const nextUrl = recordingListUrl({
            currentUrl: window.location.href,
            detailOpen,
            page: listPage,
            recordingId: detailOpen
                ? (requestedRecordingId ??
                  missingRequestedRecordingId ??
                  selectedRecordingId)
                : null,
        });
        if (!isRecordingListUrlCurrent(window.location.href, nextUrl)) {
            window.history.replaceState(null, "", nextUrl);
        }
    }, [
        listPage,
        detailOpen,
        hydrated,
        missingRequestedRecordingId,
        requestedRecordingId,
        selectedRecordingId,
    ]);
}
