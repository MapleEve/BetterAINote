"use client";

import { useEffect, useSyncExternalStore } from "react";
import {
    fetchPlaybackSettings,
    getDefaultPlaybackSettings,
    type PlaybackSettings,
    type PlaybackSettingsUpdate,
    updatePlaybackSettings as persistPlaybackSettings,
} from "@/services/playback-settings";

type Listener = () => void;
type PlaybackSettingsField = keyof PlaybackSettings;

interface PlaybackSettingsStoreState {
    settings: PlaybackSettings;
    hasLoaded: boolean;
    isLoading: boolean;
    isSaving: boolean;
    loadError: string | null;
    /**
     * Counts explicit writes per field. A load or a failed write's rollback
     * changes the value but not the version, so readers can tell a new choice
     * from a correction.
     */
    versions: Record<PlaybackSettingsField, number>;
    /** Who made each field's latest explicit write. */
    writers: Record<PlaybackSettingsField, object | null>;
}

const listeners = new Set<Listener>();

function createInitialState(): PlaybackSettingsStoreState {
    return {
        settings: getDefaultPlaybackSettings(),
        hasLoaded: false,
        isLoading: true,
        isSaving: false,
        loadError: null,
        versions: {
            defaultPlaybackSpeed: 0,
            defaultVolume: 0,
            autoPlayNext: 0,
        },
        writers: {
            defaultPlaybackSpeed: null,
            defaultVolume: null,
            autoPlayNext: null,
        },
    };
}

let storeState = createInitialState();
// Last values the server acknowledged; failed writes fall back to these, never
// to another optimistic value that may itself have failed.
let confirmedSettings = getDefaultPlaybackSettings();
let writeTail: Promise<void> | null = null;
let loadPromise: Promise<PlaybackSettings> | null = null;
let pendingSaveCount = 0;

function emitChange() {
    for (const listener of listeners) {
        listener();
    }
}

function setStoreState(
    nextState:
        | PlaybackSettingsStoreState
        | ((
              currentState: PlaybackSettingsStoreState,
          ) => PlaybackSettingsStoreState),
) {
    storeState =
        typeof nextState === "function" ? nextState(storeState) : nextState;
    emitChange();
}

function beginSave() {
    pendingSaveCount += 1;
    if (!storeState.isSaving) {
        setStoreState((currentState) => ({
            ...currentState,
            isSaving: true,
        }));
    }
}

function endSave() {
    pendingSaveCount = Math.max(0, pendingSaveCount - 1);
    if (pendingSaveCount === 0 && storeState.isSaving) {
        setStoreState((currentState) => ({
            ...currentState,
            isSaving: false,
        }));
    }
}

function fieldsOf(updates: PlaybackSettingsUpdate) {
    return Object.keys(updates) as PlaybackSettingsField[];
}

function pickFields(
    source: PlaybackSettingsUpdate,
    fields: PlaybackSettingsField[],
): PlaybackSettingsUpdate {
    return Object.fromEntries(fields.map((field) => [field, source[field]]));
}

function subscribe(listener: Listener) {
    listeners.add(listener);
    return () => {
        listeners.delete(listener);
    };
}

function getSnapshot() {
    return storeState;
}

export function getPlaybackSettingsStoreSnapshot() {
    return storeState;
}

export function ensurePlaybackSettingsLoaded() {
    if (storeState.hasLoaded) {
        return Promise.resolve(storeState.settings);
    }

    if (loadPromise) {
        return loadPromise;
    }

    if (!storeState.isLoading) {
        setStoreState((currentState) => ({
            ...currentState,
            isLoading: true,
            loadError: null,
        }));
    }

    const versionsAtLoad = storeState.versions;
    loadPromise = fetchPlaybackSettings()
        .then((loaded) => {
            // A field written while this load was running is newer than it.
            const loadedFields = pickFields(
                loaded,
                fieldsOf(loaded).filter(
                    (field) =>
                        storeState.versions[field] === versionsAtLoad[field],
                ),
            );
            const settings = { ...storeState.settings, ...loadedFields };
            confirmedSettings = { ...confirmedSettings, ...loadedFields };
            setStoreState((currentState) => ({
                ...currentState,
                settings,
                hasLoaded: true,
                isLoading: false,
                loadError: null,
            }));
            return settings;
        })
        .catch((error) => {
            const message =
                error instanceof Error && error.message.trim()
                    ? error.message
                    : "Failed to fetch playback settings";
            setStoreState((currentState) => ({
                ...currentState,
                isLoading: false,
                loadError: message,
            }));
            throw error;
        })
        .finally(() => {
            loadPromise = null;
        });

    return loadPromise;
}

/**
 * Applies updates optimistically and writes them one request at a time, in
 * call order. A write only sends fields that no later call has replaced, so
 * the newest value is always the last one the server sees.
 */
export async function savePlaybackSettings(
    updates: PlaybackSettingsUpdate,
    writer: object | null = null,
) {
    const fields = fieldsOf(updates);
    if (fields.length === 0) {
        return;
    }

    const versions = { ...storeState.versions };
    const writers = { ...storeState.writers };
    for (const field of fields) {
        versions[field] += 1;
        writers[field] = writer;
    }
    const currentFields = () =>
        fields.filter(
            (field) => storeState.versions[field] === versions[field],
        );

    setStoreState((currentState) => ({
        ...currentState,
        settings: { ...currentState.settings, ...updates },
        versions,
        writers,
    }));
    beginSave();

    const write = async () => {
        const pending = pickFields(updates, currentFields());
        await persistPlaybackSettings(pending);
        confirmedSettings = { ...confirmedSettings, ...pending };
    };
    const result = writeTail ? writeTail.then(write) : write();
    const tail = result.then(
        () => undefined,
        () => undefined,
    );
    writeTail = tail;

    try {
        await result;
        if (!storeState.hasLoaded && !loadPromise) {
            setStoreState((currentState) => ({
                ...currentState,
                hasLoaded: true,
                loadError: null,
            }));
        }
    } catch (error) {
        const failedFields = currentFields();
        setStoreState((currentState) => ({
            ...currentState,
            settings: {
                ...currentState.settings,
                ...pickFields(confirmedSettings, failedFields),
            },
        }));
        throw error;
    } finally {
        if (writeTail === tail) {
            writeTail = null;
        }
        endSave();
    }
}

export function usePlaybackSettingsStore() {
    const snapshot = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);

    useEffect(() => {
        if (!storeState.hasLoaded) {
            void ensurePlaybackSettingsLoaded().catch(() => {});
        }
    }, []);

    return {
        ...snapshot,
        ensurePlaybackSettingsLoaded,
        updatePlaybackSettings: savePlaybackSettings,
    };
}

export function __resetPlaybackSettingsStoreForTests() {
    listeners.clear();
    loadPromise = null;
    pendingSaveCount = 0;
    writeTail = null;
    confirmedSettings = getDefaultPlaybackSettings();
    storeState = createInitialState();
}
