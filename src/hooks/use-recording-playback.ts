"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import {
    getPlaybackSettingsStoreSnapshot,
    savePlaybackSettings,
    usePlaybackSettingsStore,
} from "@/features/settings/playback-settings-store";
import {
    isEditableBrowserEventTarget,
    subscribeToBrowserWindowEvent,
    syncBrowserAudioElementSource,
} from "@/lib/platform/browser-shell";
import {
    PLAYBACK_SPEED_OPTIONS,
    type PlaybackSettings,
    type PlaybackSpeed,
} from "@/services/playback-settings";

interface UseRecordingPlaybackOptions {
    audioUrl: string | null | undefined;
    onEnded?: () => void;
}

type PlaybackSaveQueue<Value> = {
    inFlight: boolean;
    queued: Value | undefined;
};

function createPlaybackSaveQueue<Value>(): PlaybackSaveQueue<Value> {
    return { inFlight: false, queued: undefined };
}

function isPlaybackAbort(error: unknown) {
    return (
        typeof error === "object" &&
        error !== null &&
        "name" in error &&
        error.name === "AbortError"
    );
}

export function useRecordingPlayback({
    audioUrl,
    onEnded,
}: UseRecordingPlaybackOptions) {
    const [isPlaying, setIsPlaying] = useState(false);
    const [currentTime, setCurrentTime] = useState(0);
    const [duration, setDuration] = useState(0);
    const [volume, setVolume] = useState(75);
    const [playbackSpeed, setPlaybackSpeed] = useState<PlaybackSpeed>(1.0);
    const [autoPlayNext, setAutoPlayNext] = useState(false);
    const { hasLoaded, settings } = usePlaybackSettingsStore();
    const audioRef = useRef<HTMLAudioElement>(null);
    const isSeekingRef = useRef(false);
    const volumeChangedByUserRef = useRef(false);
    const pendingVolumeRef = useRef<number | null>(null);
    const volumeSaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(
        null,
    );
    const audioSrc = audioUrl ?? "";

    // Player changes become the saved playback defaults so a reload keeps them.
    // Each field has one save in flight at a time and always sends the newest
    // queued value, so a slow or failed earlier write can never land after,
    // or be re-applied over, a newer player value.
    const saveQueuesRef = useRef<{
        defaultPlaybackSpeed: PlaybackSaveQueue<PlaybackSpeed>;
        defaultVolume: PlaybackSaveQueue<number>;
    }>({
        defaultPlaybackSpeed: createPlaybackSaveQueue(),
        defaultVolume: createPlaybackSaveQueue(),
    });
    // Last store value each field has accounted for; the sync effects only
    // apply store changes that did not originate from this player's saves.
    const storeSeenRef = useRef<{
        defaultPlaybackSpeed: PlaybackSpeed | null;
        defaultVolume: number | null;
    }>({ defaultPlaybackSpeed: null, defaultVolume: null });

    const queuePlaybackSave = useCallback(
        <Field extends "defaultPlaybackSpeed" | "defaultVolume">(
            field: Field,
            value: PlaybackSettings[Field],
        ) => {
            const queue = saveQueuesRef.current[field] as PlaybackSaveQueue<
                PlaybackSettings[Field]
            >;
            queue.queued = value;
            if (queue.inFlight) return;

            const pump = () => {
                const next = queue.queued;
                if (next === undefined) return;
                queue.queued = undefined;
                queue.inFlight = true;
                void savePlaybackSettings({ [field]: next })
                    .catch((error: unknown) => {
                        console.error("Error saving playback settings:", error);
                        toast.error("Failed to save playback settings", {
                            duration: 10_000,
                            id: "recording-player-settings-error",
                        });
                    })
                    .finally(() => {
                        queue.inFlight = false;
                        // Our own optimistic write or its rollback is not a
                        // new external default; keep the player's value.
                        storeSeenRef.current[field] =
                            getPlaybackSettingsStoreSnapshot().settings[field];
                        pump();
                    });
            };
            pump();
        },
        [],
    );

    const isFieldBusy = useCallback(
        (field: "defaultPlaybackSpeed" | "defaultVolume") => {
            const queue = saveQueuesRef.current[field];
            return (
                queue.inFlight ||
                queue.queued !== undefined ||
                (field === "defaultVolume" && pendingVolumeRef.current !== null)
            );
        },
        [],
    );

    const cancelPendingVolumeSave = useCallback(() => {
        if (volumeSaveTimerRef.current) {
            clearTimeout(volumeSaveTimerRef.current);
            volumeSaveTimerRef.current = null;
        }
        pendingVolumeRef.current = null;
    }, []);

    const updateVolume = useCallback(
        (
            next: number | ((previous: number) => number),
            options?: { persist?: boolean },
        ) => {
            if (options?.persist === false) {
                cancelPendingVolumeSave();
            }
            setVolume((previous) => {
                const resolved = Math.max(
                    0,
                    Math.min(
                        100,
                        Math.round(
                            typeof next === "function" ? next(previous) : next,
                        ),
                    ),
                );
                if (resolved !== previous && options?.persist !== false) {
                    volumeChangedByUserRef.current = true;
                }
                return resolved;
            });
        },
        [cancelPendingVolumeSave],
    );

    useEffect(() => {
        if (!volumeChangedByUserRef.current) return;
        volumeChangedByUserRef.current = false;
        cancelPendingVolumeSave();
        // Muting is a transient player state, not a new default volume, so it
        // also drops any drag value that was still waiting to be saved.
        if (volume === 0) return;
        // Coalesce slider drags into one settings write of the latest value.
        pendingVolumeRef.current = volume;
        volumeSaveTimerRef.current = setTimeout(() => {
            volumeSaveTimerRef.current = null;
            const latest = pendingVolumeRef.current;
            pendingVolumeRef.current = null;
            if (latest !== null) queuePlaybackSave("defaultVolume", latest);
        }, 400);
    }, [cancelPendingVolumeSave, queuePlaybackSave, volume]);

    useEffect(
        () => () => {
            if (volumeSaveTimerRef.current) {
                clearTimeout(volumeSaveTimerRef.current);
                volumeSaveTimerRef.current = null;
            }
            const latest = pendingVolumeRef.current;
            pendingVolumeRef.current = null;
            if (latest !== null) queuePlaybackSave("defaultVolume", latest);
        },
        [queuePlaybackSave],
    );

    // Each default syncs on its own so saving one never resets the others
    // (for example a speed change must not un-mute the player), and only
    // store changes from elsewhere (initial load, the settings dialog) apply.
    useEffect(() => {
        if (!hasLoaded) return;
        if (isFieldBusy("defaultVolume")) {
            storeSeenRef.current.defaultVolume = settings.defaultVolume;
            return;
        }
        if (storeSeenRef.current.defaultVolume === settings.defaultVolume) {
            return;
        }
        storeSeenRef.current.defaultVolume = settings.defaultVolume;
        setVolume(settings.defaultVolume);
    }, [hasLoaded, isFieldBusy, settings.defaultVolume]);

    useEffect(() => {
        if (!hasLoaded) return;
        if (isFieldBusy("defaultPlaybackSpeed")) {
            storeSeenRef.current.defaultPlaybackSpeed =
                settings.defaultPlaybackSpeed;
            return;
        }
        if (
            storeSeenRef.current.defaultPlaybackSpeed ===
            settings.defaultPlaybackSpeed
        ) {
            return;
        }
        storeSeenRef.current.defaultPlaybackSpeed =
            settings.defaultPlaybackSpeed;
        setPlaybackSpeed(settings.defaultPlaybackSpeed);
    }, [hasLoaded, isFieldBusy, settings.defaultPlaybackSpeed]);

    useEffect(() => {
        if (!hasLoaded) {
            return;
        }
        setAutoPlayNext(settings.autoPlayNext);
    }, [hasLoaded, settings.autoPlayNext]);

    useEffect(() => {
        setCurrentTime(0);
        setDuration(0);
        setIsPlaying(false);

        const audio = audioRef.current;
        if (!audio) {
            return;
        }

        audio.currentTime = 0;
        audio.pause();
        syncBrowserAudioElementSource(audio, audioSrc);
    }, [audioSrc]);

    useEffect(() => {
        const audio = audioRef.current;
        if (!audio) {
            return;
        }

        audio.volume = volume / 100;
    }, [volume]);

    useEffect(() => {
        const audio = audioRef.current;
        if (!audio) {
            return;
        }

        audio.playbackRate = playbackSpeed;
    }, [playbackSpeed]);

    useEffect(() => {
        const audio = audioRef.current;
        if (!audio) {
            return;
        }

        const updateTime = () => {
            if (!isSeekingRef.current) {
                setCurrentTime(audio.currentTime);
            }
        };
        const updateDuration = () => {
            if (audio.duration && !Number.isNaN(audio.duration)) {
                setDuration(audio.duration);
            }
        };
        const handlePlaybackEnded = () => {
            setIsPlaying(false);
            if (autoPlayNext && onEnded) {
                onEnded();
            }
        };
        const handleSeeked = () => {
            isSeekingRef.current = false;
            setCurrentTime(audio.currentTime);
        };

        syncBrowserAudioElementSource(audio, audioSrc);
        audio.addEventListener("timeupdate", updateTime);
        audio.addEventListener("loadedmetadata", updateDuration);
        audio.addEventListener("durationchange", updateDuration);
        audio.addEventListener("ended", handlePlaybackEnded);
        audio.addEventListener("seeked", handleSeeked);

        if (audio.duration && !Number.isNaN(audio.duration)) {
            setDuration(audio.duration);
        }

        return () => {
            audio.removeEventListener("timeupdate", updateTime);
            audio.removeEventListener("loadedmetadata", updateDuration);
            audio.removeEventListener("durationchange", updateDuration);
            audio.removeEventListener("ended", handlePlaybackEnded);
            audio.removeEventListener("seeked", handleSeeked);
        };
    }, [audioSrc, autoPlayNext, onEnded]);

    const togglePlayPause = useCallback(() => {
        const audio = audioRef.current;
        if (!audio || !audioSrc) {
            return;
        }

        if (isPlaying) {
            audio.pause();
            setIsPlaying(false);
            return;
        } else {
            audio.playbackRate = playbackSpeed;
            audio
                .play()
                .then(() => {
                    setIsPlaying(true);
                })
                .catch((error) => {
                    if (isPlaybackAbort(error)) {
                        return;
                    }
                    setIsPlaying(false);
                    console.error("Error playing audio:", error);
                    toast.error("Failed to play audio", {
                        duration: 10_000,
                        id: "recording-player-playback-error",
                    });
                });
        }
    }, [audioSrc, isPlaying, playbackSpeed]);

    const seekToSliderValue = useCallback((value: number[]) => {
        const audio = audioRef.current;
        if (!audio) {
            return;
        }

        const percentage = value[0];
        const audioDuration = audio.duration;

        if (!audioDuration || Number.isNaN(audioDuration)) {
            audio.load();
            return;
        }

        const nextTime = (percentage / 100) * audioDuration;
        isSeekingRef.current = true;
        audio.currentTime = nextTime;
        setCurrentTime(nextTime);
    }, []);

    const cyclePlaybackSpeed = useCallback(() => {
        const currentIndex = PLAYBACK_SPEED_OPTIONS.indexOf(playbackSpeed);
        const nextIndex = (currentIndex + 1) % PLAYBACK_SPEED_OPTIONS.length;
        const nextSpeed = PLAYBACK_SPEED_OPTIONS[nextIndex] ?? 1.0;

        setPlaybackSpeed(nextSpeed);
        queuePlaybackSave("defaultPlaybackSpeed", nextSpeed);

        const audio = audioRef.current;
        if (!audio) {
            return;
        }

        audio.playbackRate = nextSpeed;
    }, [playbackSpeed, queuePlaybackSave]);

    useEffect(() => {
        const removeKeydownListener = subscribeToBrowserWindowEvent(
            "keydown",
            (event) => {
                if (isEditableBrowserEventTarget(event.target)) {
                    return;
                }

                switch (event.key) {
                    case " ": {
                        event.preventDefault();
                        togglePlayPause();
                        break;
                    }
                    case "ArrowLeft": {
                        event.preventDefault();
                        const audio = audioRef.current;
                        if (audio && duration > 0) {
                            const nextTime = Math.max(0, currentTime - 5);
                            audio.currentTime = nextTime;
                            setCurrentTime(nextTime);
                        }
                        break;
                    }
                    case "ArrowRight": {
                        event.preventDefault();
                        const audio = audioRef.current;
                        if (audio && duration > 0) {
                            const nextTime = Math.min(
                                duration,
                                currentTime + 5,
                            );
                            audio.currentTime = nextTime;
                            setCurrentTime(nextTime);
                        }
                        break;
                    }
                    case "ArrowUp": {
                        event.preventDefault();
                        updateVolume((previous) => previous + 5);
                        break;
                    }
                    case "ArrowDown": {
                        event.preventDefault();
                        updateVolume((previous) => previous - 5);
                        break;
                    }
                }
            },
        );

        return removeKeydownListener;
    }, [currentTime, duration, togglePlayPause, updateVolume]);

    const progress = duration > 0 ? (currentTime / duration) * 100 : 0;
    const playbackSpeedLabel = `${
        Number.isInteger(playbackSpeed)
            ? playbackSpeed.toFixed(1)
            : playbackSpeed
    }×`;

    return {
        audioRef,
        audioSrc,
        currentTime,
        cyclePlaybackSpeed,
        duration,
        isPlaying,
        playbackSpeedLabel,
        progress,
        seekToSliderValue,
        setVolume: updateVolume,
        togglePlayPause,
        volume,
    };
}
