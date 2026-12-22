"use client";

import { Pause, Volume2, VolumeX } from "lucide-react";
import {
    PlayGlyph,
    SkipBackGlyph,
    SkipForwardGlyph,
} from "@/components/icons/glyphs";
import { Button } from "@/components/ui/button";
import { IconButton } from "@/components/ui/icon-button";
import {
    Popover,
    PopoverContent,
    PopoverTrigger,
} from "@/components/ui/popover";
import { RoundButton } from "@/components/ui/round-button";
import { Slider } from "@/components/ui/slider";
import { cn } from "@/lib/utils";
import styles from "./player-controls.module.css";

export type PlayerControlsLabels = {
    back: string;
    forward: string;
    pause: string;
    play: string;
    progress: string;
    speed: string;
    toggleMute: string;
    volume: string;
    volumeLevel: string;
};

export type PlayerControlsProps = {
    currentTimeLabel: string;
    disabled?: boolean;
    durationLabel: string;
    isPlaying: boolean;
    labels: PlayerControlsLabels;
    onCyclePlaybackSpeed: () => void;
    onSeekBySeconds: (seconds: number) => void;
    onSeekToPercent: (percent: number) => void;
    onToggleMute: () => void;
    onTogglePlayPause: () => void;
    onVolumeChange: (volume: number) => void;
    onVolumeOpenChange: (open: boolean) => void;
    /** 0 to 100. */
    progress: number;
    speedLabel: string;
    /** 0 to 100. */
    volume: number;
    volumeOpen: boolean;
};

export function PlayerControls({
    currentTimeLabel,
    disabled = false,
    durationLabel,
    isPlaying,
    labels,
    onCyclePlaybackSpeed,
    onSeekBySeconds,
    onSeekToPercent,
    onToggleMute,
    onTogglePlayPause,
    onVolumeChange,
    onVolumeOpenChange,
    progress,
    speedLabel,
    volume,
    volumeOpen,
}: PlayerControlsProps) {
    const muted = volume === 0;
    const VolumeIcon = muted ? VolumeX : Volume2;
    return (
        <div
            aria-disabled={disabled || undefined}
            className={styles.controls}
            data-panel="dashboard-recording-player-controls"
            data-slot="player-controls"
            data-state={
                disabled
                    ? "disabled"
                    : muted
                      ? "muted"
                      : isPlaying
                        ? "playing"
                        : "ready"
            }
        >
            <RoundButton
                aria-label={labels.back}
                data-control="dashboard-player-back"
                disabled={disabled}
                onClick={() => onSeekBySeconds(-5)}
            >
                <SkipBackGlyph />
            </RoundButton>
            <RoundButton
                aria-label={isPlaying ? labels.pause : labels.play}
                data-control="dashboard-player-play"
                data-state={
                    disabled ? "disabled" : isPlaying ? "playing" : "paused"
                }
                disabled={disabled}
                onClick={onTogglePlayPause}
                size="play"
            >
                {isPlaying ? <Pause aria-hidden="true" /> : <PlayGlyph />}
            </RoundButton>
            <RoundButton
                aria-label={labels.forward}
                data-control="dashboard-player-forward"
                disabled={disabled}
                onClick={() => onSeekBySeconds(5)}
            >
                <SkipForwardGlyph />
            </RoundButton>
            <div className={styles.timeline}>
                <span
                    className={cn(styles.time, disabled && styles.muted)}
                    data-part="dashboard-player-current-time"
                >
                    {disabled ? "—" : currentTimeLabel}
                </span>
                <Slider
                    aria-label={labels.progress}
                    data-control="dashboard-player-seek"
                    disabled={disabled}
                    onKeyDown={(event) => {
                        const target = {
                            ArrowLeft: progress - 5,
                            ArrowRight: progress + 5,
                            End: 100,
                            Home: 0,
                        }[event.key];
                        if (target === undefined) return;
                        event.preventDefault();
                        onSeekToPercent(target);
                    }}
                    onValueChange={([value]) => onSeekToPercent(value ?? 0)}
                    value={[progress]}
                />
                <span
                    className={cn(styles.time, disabled && styles.muted)}
                    data-part="dashboard-player-duration"
                >
                    {disabled ? "—" : durationLabel}
                </span>
            </div>
            <Button
                aria-label={labels.speed}
                data-control="dashboard-player-speed"
                disabled={disabled}
                mono
                onClick={onCyclePlaybackSpeed}
                type="button"
                variant="ghost"
            >
                {speedLabel}
            </Button>
            <Popover onOpenChange={onVolumeOpenChange} open={volumeOpen}>
                <PopoverTrigger asChild>
                    <RoundButton
                        aria-label={labels.volumeLevel}
                        data-control="dashboard-player-volume"
                        disabled={disabled}
                        size="sm"
                        title={labels.volumeLevel}
                    >
                        <VolumeIcon aria-hidden="true" />
                    </RoundButton>
                </PopoverTrigger>
                <PopoverContent
                    align="end"
                    aria-label={labels.volume}
                    className="w-56"
                    data-panel="dashboard-player-volume-popover"
                    padding="sm"
                    side="top"
                    sideOffset={8}
                >
                    <div className="flex items-center gap-2">
                        <IconButton
                            aria-label={labels.toggleMute}
                            aria-pressed={muted}
                            data-control="dashboard-player-volume-mute"
                            onClick={onToggleMute}
                            size="titlebar"
                        >
                            <VolumeIcon aria-hidden="true" />
                        </IconButton>
                        <Slider
                            aria-label={labels.volume}
                            data-control="dashboard-player-volume-slider"
                            onValueChange={([value]) =>
                                onVolumeChange(value ?? volume)
                            }
                            value={[volume]}
                        />
                        <span className={styles.volume}>{volume}</span>
                    </div>
                </PopoverContent>
            </Popover>
        </div>
    );
}
