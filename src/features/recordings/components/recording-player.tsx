"use client";

import type * as React from "react";
import { useEffect, useState } from "react";
import { PlayerControls } from "@/components/business/player-controls";
import { PlayerPanel } from "@/components/business/player-panel";
import {
    UserTagAddButton,
    UserTagButton,
    UserTagOverflowButton,
} from "@/components/business/user-tag";
import { useLanguage } from "@/components/language-provider";
import type { BadgeTone } from "@/components/ui/badge";
import {
    type PlaybackLevels,
    useRecordingPlayback,
} from "@/hooks/use-recording-playback";
import { getRecordingCapabilityState } from "@/lib/data-sources/catalog";
import { getSourceProviderLabel } from "@/lib/data-sources/presentation";
import { formatRecordingDuration } from "@/lib/format-date";
import type { RecordingTag } from "@/lib/recording-tags";
import type { Recording } from "@/types/recording";
import { formatPlayerDate } from "./player-format";

export type RecordingPlayerProps = {
    isTagManagerOpen?: boolean;
    levels?: PlaybackLevels;
    onEnded?: () => void;
    onToggleTagManager?: () => void;
    recording: Recording;
    status?: { label: string; tone: BadgeTone } | null;
    tagManagerPanel?: React.ReactNode;
    tags?: RecordingTag[];
};

/** Plays the open recording and shows what it is, where it is from and its tags. */
export function RecordingPlayer({
    isTagManagerOpen = false,
    levels,
    onEnded,
    onToggleTagManager,
    recording,
    status,
    tagManagerPanel,
    tags = recording.tags,
}: RecordingPlayerProps) {
    const { language, t } = useLanguage();
    const [volumeOpen, setVolumeOpen] = useState(false);
    const {
        audioRef,
        audioSrc,
        currentTime,
        cyclePlaybackSpeed,
        duration,
        isPlaying,
        playbackSpeedLabel,
        progress,
        seekToSliderValue,
        setVolume,
        toggleMute,
        togglePlayPause,
        volume,
    } = useRecordingPlayback({ audioUrl: recording.audioUrl, levels, onEnded });

    const disabled = !recording.hasAudio || !audioSrc;
    // Some sources never hand over audio. For the others it should be here.
    const noAudioReason = getRecordingCapabilityState({
        hasAudio: recording.hasAudio,
        sourceProvider: recording.sourceProvider,
    }).providerSupportsAudioDownload
        ? "audioMissing"
        : "noAudio";
    const canSeek = !disabled && duration > 0;

    useEffect(() => {
        if (disabled) setVolumeOpen(false);
    }, [disabled]);

    const seekBySeconds = (seconds: number) => {
        const audio = audioRef.current;
        if (!audio || !canSeek) return;
        const nextTime = Math.min(
            duration,
            Math.max(0, audio.currentTime + seconds),
        );
        audio.currentTime = nextTime;
        seekToSliderValue([(nextTime / duration) * 100]);
    };

    const seekToPercent = (percent: number) => {
        if (!canSeek) return;
        seekToSliderValue([Math.min(100, Math.max(0, percent))]);
    };

    const [firstTag] = tags;
    const tagControlProps = {
        "aria-expanded": isTagManagerOpen,
        "data-control": "recording-tag-manager",
        "data-state": isTagManagerOpen ? "open" : "idle",
        onClick: onToggleTagManager,
    };

    return (
        <PlayerPanel
            dateLabel={formatPlayerDate(recording.startTime)}
            noAudio={
                disabled
                    ? {
                          description: t(
                              `recordingDetail.player.${noAudioReason}Description`,
                          ),
                          title: t(
                              `recordingDetail.player.${noAudioReason}Title`,
                          ),
                      }
                    : null
            }
            source={
                recording.sourceProvider
                    ? {
                          label:
                              getSourceProviderLabel(
                                  recording.sourceProvider,
                                  language,
                              ) ?? recording.sourceProvider,
                          provider: recording.sourceProvider,
                      }
                    : null
            }
            status={status}
            tags={
                <>
                    {firstTag ? (
                        <UserTagButton {...tagControlProps} tag={firstTag} />
                    ) : (
                        <UserTagAddButton {...tagControlProps}>
                            {t("recordingDetail.player.tags")}
                        </UserTagAddButton>
                    )}
                    {tags.length > 1 ? (
                        <UserTagOverflowButton
                            aria-expanded={isTagManagerOpen}
                            count={tags.length - 1}
                            data-part="recording-tag-overflow"
                            onClick={onToggleTagManager}
                        />
                    ) : null}
                    {isTagManagerOpen ? tagManagerPanel : null}
                </>
            }
        >
            <PlayerControls
                currentTimeLabel={formatRecordingDuration(currentTime * 1000)}
                disabled={disabled}
                durationLabel={formatRecordingDuration(
                    duration > 0 ? duration * 1000 : recording.duration,
                )}
                isPlaying={isPlaying}
                labels={{
                    back: t("recordingDetail.player.backFiveSeconds"),
                    forward: t("recordingDetail.player.forwardFiveSeconds"),
                    pause: t("recordingDetail.player.pause"),
                    play: t("recordingDetail.player.play"),
                    progress: t("recordingDetail.player.progress"),
                    speed: t("recordingDetail.player.cyclePlaybackSpeed"),
                    toggleMute: t("recordingDetail.player.toggleMute"),
                    volume: t("recordingDetail.player.volume"),
                    volumeLevel: t("recordingDetail.player.volumeLevel", {
                        volume,
                    }),
                }}
                onCyclePlaybackSpeed={cyclePlaybackSpeed}
                onSeekBySeconds={seekBySeconds}
                onSeekToPercent={seekToPercent}
                onToggleMute={toggleMute}
                onTogglePlayPause={togglePlayPause}
                onVolumeChange={setVolume}
                onVolumeOpenChange={setVolumeOpen}
                progress={progress}
                speedLabel={playbackSpeedLabel}
                volume={volume}
                volumeOpen={volumeOpen && !disabled}
            />
            {audioSrc ? (
                <audio hidden preload="metadata" ref={audioRef} src={audioSrc}>
                    <track kind="captions" />
                </audio>
            ) : null}
        </PlayerPanel>
    );
}
