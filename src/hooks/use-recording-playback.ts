"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { usePlaybackSettingsStore } from "@/features/settings/playback-settings-store";
import {
    isBrowserKeyHandledElsewhere,
    isEditableBrowserEventTarget,
    subscribeToBrowserWindowEvent,
    syncBrowserAudioElementSource,
} from "@/lib/platform/browser-shell";
import {
    PLAYBACK_SPEED_OPTIONS,
    type PlaybackSpeed,
} from "@/services/playback-settings";

interface UseRecordingPlaybackOptions {
    audioUrl: string | null | undefined;
    /** Pass the page's own so that they outlive the player. */
    levels?: PlaybackLevels;
    onEnded?: () => void;
}

function isPlaybackAbort(error: unknown) {
    return (
        typeof error === "object" &&
        error !== null &&
        "name" in error &&
        error.name === "AbortError"
    );
}

/** Volume, speed and autoplay: the saved defaults until changed by hand. */
export function usePlaybackLevels() {
    const [volume, setVolume] = useState(75);
    const [playbackSpeed, setPlaybackSpeed] = useState<PlaybackSpeed>(1.0);
    const [autoPlayNext, setAutoPlayNext] = useState(false);
    const { hasLoaded, settings } = usePlaybackSettingsStore();
    const hasAppliedDefaultsRef = useRef(false);
    const changedByUserRef = useRef({ speed: false, volume: false });
    const mutedFromVolumeRef = useRef<number | null>(null);

    useEffect(() => {
        if (!hasLoaded) {
            return;
        }

        // Defaults that arrive late must not undo a change already made here.
        const isFirstLoad = !hasAppliedDefaultsRef.current;
        hasAppliedDefaultsRef.current = true;
        if (!isFirstLoad || !changedByUserRef.current.volume) {
            mutedFromVolumeRef.current = null;
            setVolume(settings.defaultVolume);
        }
        if (!isFirstLoad || !changedByUserRef.current.speed) {
            setPlaybackSpeed(settings.defaultPlaybackSpeed);
        }
        setAutoPlayNext(settings.autoPlayNext);
    }, [
        hasLoaded,
        settings.autoPlayNext,
        settings.defaultPlaybackSpeed,
        settings.defaultVolume,
    ]);

    const changeVolume = useCallback(
        (next: number | ((previous: number) => number)) => {
            changedByUserRef.current.volume = true;
            mutedFromVolumeRef.current = null;
            setVolume(next);
        },
        [],
    );

    const toggleMute = useCallback(() => {
        changedByUserRef.current.volume = true;
        if (volume > 0) {
            mutedFromVolumeRef.current = volume;
            setVolume(0);
            return;
        }
        setVolume(mutedFromVolumeRef.current ?? 70);
        mutedFromVolumeRef.current = null;
    }, [volume]);

    const changeSpeed = useCallback((next: PlaybackSpeed) => {
        changedByUserRef.current.speed = true;
        setPlaybackSpeed(next);
    }, []);

    return {
        autoPlayNext,
        changeSpeed,
        changeVolume,
        playbackSpeed,
        toggleMute,
        volume,
    };
}

export type PlaybackLevels = ReturnType<typeof usePlaybackLevels>;

export function useRecordingPlayback({
    audioUrl,
    levels: sharedLevels,
    onEnded,
}: UseRecordingPlaybackOptions) {
    const ownLevels = usePlaybackLevels();
    const {
        autoPlayNext,
        changeSpeed,
        changeVolume,
        playbackSpeed,
        toggleMute,
        volume,
    } = sharedLevels ?? ownLevels;
    const [isPlaying, setIsPlaying] = useState(false);
    const [currentTime, setCurrentTime] = useState(0);
    const [duration, setDuration] = useState(0);
    const audioRef = useRef<HTMLAudioElement>(null);
    const isSeekingRef = useRef(false);
    const handleEndedRef = useRef<(() => void) | undefined>(undefined);
    const audioSrc = audioUrl ?? "";

    useEffect(() => {
        handleEndedRef.current = autoPlayNext ? onEnded : undefined;
    }, [autoPlayNext, onEnded]);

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

    // Runs after every render because the audio element can mount later than
    // the values it has to match.
    useEffect(() => {
        const audio = audioRef.current;
        if (!audio) {
            return;
        }

        if (audio.volume !== volume / 100) {
            audio.volume = volume / 100;
        }
        // Loading a new source resets playbackRate to defaultPlaybackRate.
        if (audio.defaultPlaybackRate !== playbackSpeed) {
            audio.defaultPlaybackRate = playbackSpeed;
        }
        if (audio.playbackRate !== playbackSpeed) {
            audio.playbackRate = playbackSpeed;
        }
    });

    // Binds once per source. `onEnded` is a new function on every render of the
    // caller, and this effect sets state: depending on it would let each render
    // schedule the next one until React stops with "Maximum update depth".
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
            handleEndedRef.current?.();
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
    }, [audioSrc]);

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

        changeSpeed(nextSpeed);

        const audio = audioRef.current;
        if (!audio) {
            return;
        }

        audio.playbackRate = nextSpeed;
    }, [changeSpeed, playbackSpeed]);

    useEffect(() => {
        const removeKeydownListener = subscribeToBrowserWindowEvent(
            "keydown",
            (event) => {
                if (
                    isEditableBrowserEventTarget(event.target) ||
                    isBrowserKeyHandledElsewhere(event)
                ) {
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
                        changeVolume((previous) => Math.min(100, previous + 5));
                        break;
                    }
                    case "ArrowDown": {
                        event.preventDefault();
                        changeVolume((previous) => Math.max(0, previous - 5));
                        break;
                    }
                }
            },
        );

        return removeKeydownListener;
    }, [changeVolume, currentTime, duration, togglePlayPause]);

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
        setVolume: changeVolume,
        toggleMute,
        togglePlayPause,
        volume,
    };
}
