"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import {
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
    type PlaybackSettingsUpdate,
    type PlaybackSpeed,
} from "@/services/playback-settings";

interface UseRecordingPlaybackOptions {
    audioUrl: string | null | undefined;
    onEnded?: () => void;
}

const VOLUME_SAVE_DELAY_MS = 400;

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
    const { hasLoaded, settings, versions, writers } =
        usePlaybackSettingsStore();
    const audioRef = useRef<HTMLAudioElement>(null);
    const isSeekingRef = useRef(false);
    const volumeRef = useRef(volume);
    const playbackSpeedRef = useRef<PlaybackSpeed>(playbackSpeed);
    // Identifies this player's own writes in the store.
    const writerRef = useRef<object>({});
    // Whether the user changed the field here since a default was last applied.
    const touchedRef = useRef({ speed: false, volume: false });
    const seenVersionsRef = useRef(versions);
    const pendingVolumeRef = useRef<number | null>(null);
    const volumeSaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(
        null,
    );
    const audioSrc = audioUrl ?? "";

    // Player changes become the saved playback defaults so a reload keeps them.
    const persistPlaybackPreference = useCallback(
        (updates: PlaybackSettingsUpdate) => {
            void savePlaybackSettings(updates, writerRef.current).catch(
                (error: unknown) => {
                    console.error("Error saving playback settings:", error);
                    toast.error("Failed to save playback settings", {
                        duration: 10_000,
                        id: "recording-player-settings-error",
                    });
                },
            );
        },
        [],
    );

    const takePendingVolume = useCallback(() => {
        if (volumeSaveTimerRef.current) {
            clearTimeout(volumeSaveTimerRef.current);
            volumeSaveTimerRef.current = null;
        }
        const pendingVolume = pendingVolumeRef.current;
        pendingVolumeRef.current = null;
        return pendingVolume;
    }, []);

    const flushPendingVolume = useCallback(() => {
        const pendingVolume = takePendingVolume();
        if (pendingVolume !== null) {
            persistPlaybackPreference({ defaultVolume: pendingVolume });
        }
    }, [persistPlaybackPreference, takePendingVolume]);

    const applyVolume = useCallback((nextVolume: number) => {
        volumeRef.current = nextVolume;
        setVolume(nextVolume);
    }, []);

    const updateVolume = useCallback(
        (
            next: number | ((previous: number) => number),
            options?: { persist?: boolean },
        ) => {
            const previous = volumeRef.current;
            const resolved = Math.max(
                0,
                Math.min(
                    100,
                    Math.round(
                        typeof next === "function" ? next(previous) : next,
                    ),
                ),
            );
            touchedRef.current.volume = true;
            if (options?.persist === false) {
                // The mute button is transient; the volume chosen just before
                // it still counts.
                flushPendingVolume();
            } else if (resolved === 0) {
                // Dragging to zero mutes; drop the values passed on the way.
                takePendingVolume();
            } else if (resolved !== previous) {
                // Coalesce slider drags into one write of the latest value.
                takePendingVolume();
                pendingVolumeRef.current = resolved;
                volumeSaveTimerRef.current = setTimeout(
                    flushPendingVolume,
                    VOLUME_SAVE_DELAY_MS,
                );
            }
            applyVolume(resolved);
        },
        [applyVolume, flushPendingVolume, takePendingVolume],
    );

    useEffect(() => {
        const removePageHideListener = subscribeToBrowserWindowEvent(
            "pagehide",
            flushPendingVolume,
        );
        return () => {
            removePageHideListener();
            flushPendingVolume();
        };
    }, [flushPendingVolume]);

    // A new choice made elsewhere (the settings dialog) always applies here.
    // A load or a rollback only corrects a value the user has not changed
    // since, and this player's own writes are already in its state. Fields
    // sync separately, so saving a speed never un-mutes the player.
    const shouldApplyDefault = useCallback(
        (
            field: "defaultPlaybackSpeed" | "defaultVolume",
            version: number,
            writer: object | null,
            touched: boolean,
        ) => {
            const isNewChoice = seenVersionsRef.current[field] !== version;
            seenVersionsRef.current = {
                ...seenVersionsRef.current,
                [field]: version,
            };
            return isNewChoice ? writer !== writerRef.current : !touched;
        },
        [],
    );

    useEffect(() => {
        if (
            !hasLoaded ||
            !shouldApplyDefault(
                "defaultVolume",
                versions.defaultVolume,
                writers.defaultVolume,
                touchedRef.current.volume,
            )
        ) {
            return;
        }
        touchedRef.current.volume = false;
        takePendingVolume();
        applyVolume(settings.defaultVolume);
    }, [
        applyVolume,
        hasLoaded,
        settings.defaultVolume,
        shouldApplyDefault,
        takePendingVolume,
        versions.defaultVolume,
        writers.defaultVolume,
    ]);

    useEffect(() => {
        if (
            !hasLoaded ||
            !shouldApplyDefault(
                "defaultPlaybackSpeed",
                versions.defaultPlaybackSpeed,
                writers.defaultPlaybackSpeed,
                touchedRef.current.speed,
            )
        ) {
            return;
        }
        touchedRef.current.speed = false;
        playbackSpeedRef.current = settings.defaultPlaybackSpeed;
        setPlaybackSpeed(settings.defaultPlaybackSpeed);
    }, [
        hasLoaded,
        settings.defaultPlaybackSpeed,
        shouldApplyDefault,
        versions.defaultPlaybackSpeed,
        writers.defaultPlaybackSpeed,
    ]);

    useEffect(() => {
        if (hasLoaded) {
            setAutoPlayNext(settings.autoPlayNext);
        }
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
        const currentIndex = PLAYBACK_SPEED_OPTIONS.indexOf(
            playbackSpeedRef.current,
        );
        const nextIndex = (currentIndex + 1) % PLAYBACK_SPEED_OPTIONS.length;
        const nextSpeed = PLAYBACK_SPEED_OPTIONS[nextIndex] ?? 1.0;

        touchedRef.current.speed = true;
        playbackSpeedRef.current = nextSpeed;
        setPlaybackSpeed(nextSpeed);
        persistPlaybackPreference({ defaultPlaybackSpeed: nextSpeed });

        const audio = audioRef.current;
        if (!audio) {
            return;
        }

        audio.playbackRate = nextSpeed;
    }, [persistPlaybackPreference]);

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
