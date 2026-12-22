"use client";
import {
    Pause,
    Play,
    SkipBack,
    SkipForward,
    Volume2,
    VolumeX,
} from "lucide-react";
import { useLanguage } from "@/components/language-provider";
import { Button } from "@/components/ui/button";
import { CardContent } from "@/components/ui/card";
import {
    Popover,
    PopoverContent,
    PopoverTrigger,
} from "@/components/ui/popover";
import { Slider } from "@/components/ui/slider";
import {
    formatPlayerTime,
    playerVolumeLevel,
} from "@/features/recordings/components/player-primitives";
import { cn } from "@/lib/utils";

const DASHBOARD_PLAYER_TIME_CLASS_NAME =
    "min-w-11 shrink-0 text-center font-mono text-xs tabular-nums text-muted-foreground max-[640px]:min-w-9";

const DASHBOARD_PLAYER_DURATION_CLASS_NAME =
    "min-w-11 shrink-0 text-center font-mono text-xs tabular-nums text-muted-foreground max-[640px]:min-w-9";

const DASHBOARD_PLAYER_DISABLED_CLASS_NAME =
    "pointer-events-none opacity-[0.42] data-[disabled]:opacity-[0.42]";

const DASHBOARD_PLAYER_DISABLED_BUTTON_CLASS_NAME =
    "disabled:cursor-not-allowed disabled:opacity-[0.42] disabled:pointer-events-auto";

const DASHBOARD_PLAYER_SPEED_CLASS_NAME =
    "min-w-[50px] shrink-0 font-mono font-semibold max-[640px]:ml-auto max-[640px]:w-[50.75px] max-[640px]:min-w-[50.75px] max-[640px]:basis-[50.75px] max-[640px]:grow-0 max-[640px]:shrink-0";

type DashboardRecordingPlayerControlsProps = {
    currentTime: number;
    duration: number;
    isPlaying: boolean;
    onCyclePlaybackSpeed: () => void;
    onSeekBySeconds: (seconds: number) => void;
    onSeekToPercent: (percent: number) => void;
    onToggleMute: () => void;
    onTogglePlayPause: () => void;
    onVolumeChange: (volume: number) => void;
    onVolumeOpenChange: (open: boolean) => void;
    playbackDisabled: boolean;
    playbackSpeedLabel: string;
    progress: number;
    volume: number;
    volumePopoverOpen: boolean;
};

function DashboardPlayerSeekSlider({
    disabled,
    onSeekToPercent,
    progress,
    progressPct,
}: {
    disabled: boolean;
    onSeekToPercent: (percent: number) => void;
    progress: number;
    progressPct: number;
}) {
    const { t } = useLanguage();
    const controlState = disabled ? "disabled" : "ready";

    return (
        <span
            className="relative block min-w-[96px] flex-1"
            data-part="dashboard-player-seek-shell"
        >
            <Slider
                className={cn(
                    "flex-none",
                    disabled && DASHBOARD_PLAYER_DISABLED_CLASS_NAME,
                )}
                disabled={disabled}
                data-pct={progressPct}
                data-control="dashboard-player-seek"
                data-state={controlState}
                max={100}
                min={0}
                rangeProps={{
                    "data-pct": progressPct,
                }}
                step={1}
                thumbProps={{
                    "data-pct": progressPct,
                }}
                aria-disabled={disabled ? "true" : undefined}
                aria-label={t("recordingDetail.player.progress")}
                aria-valuemax={100}
                aria-valuemin={0}
                aria-valuenow={Math.round(progress)}
                onClick={(event) => {
                    const rect = event.currentTarget.getBoundingClientRect();
                    if (rect.width <= 0) {
                        return;
                    }
                    onSeekToPercent(
                        ((event.clientX - rect.left) / rect.width) * 100,
                    );
                }}
                onKeyDown={(event) => {
                    if (event.key === "ArrowLeft") {
                        event.preventDefault();
                        onSeekToPercent(progress - 5);
                    }
                    if (event.key === "ArrowRight") {
                        event.preventDefault();
                        onSeekToPercent(progress + 5);
                    }
                    if (event.key === "Home") {
                        event.preventDefault();
                        onSeekToPercent(0);
                    }
                    if (event.key === "End") {
                        event.preventDefault();
                        onSeekToPercent(100);
                    }
                }}
                tabIndex={disabled ? -1 : 0}
                value={[progress]}
                onValueChange={(values) => onSeekToPercent(values[0] ?? 0)}
            />
        </span>
    );
}

export function DashboardRecordingPlayerControls({
    currentTime,
    duration,
    isPlaying,
    onCyclePlaybackSpeed,
    onSeekBySeconds,
    onSeekToPercent,
    onToggleMute,
    onTogglePlayPause,
    onVolumeChange,
    onVolumeOpenChange,
    playbackDisabled,
    playbackSpeedLabel,
    progress,
    volume,
    volumePopoverOpen,
}: DashboardRecordingPlayerControlsProps) {
    const { t } = useLanguage();
    const volumeMuted = volume === 0;
    const playerControlsState = playbackDisabled
        ? "disabled"
        : volumeMuted
          ? "muted"
          : isPlaying
            ? "playing"
            : "ready";
    const playerControlState = playbackDisabled ? "disabled" : "ready";
    const playerProgressPct = Math.max(0, Math.min(100, Math.round(progress)));

    return (
        <CardContent
            className="flex min-w-0 flex-wrap items-center gap-x-[12px] gap-y-2 overflow-visible p-0 max-[640px]:gap-x-2"
            aria-disabled={playbackDisabled ? "true" : undefined}
            data-panel="dashboard-recording-player-controls"
            data-state={playerControlsState}
        >
            <Button
                variant="outline"
                size="icon"
                type="button"
                aria-label={t("recordingDetail.player.backFiveSeconds")}
                className={cn(
                    "shrink-0 rounded-full text-[var(--fg-secondary)] hover:text-foreground max-[640px]:size-8 [&_svg]:size-4 [&_svg]:fill-current",
                    DASHBOARD_PLAYER_DISABLED_BUTTON_CLASS_NAME,
                )}
                data-control="dashboard-player-back"
                data-state={playerControlState}
                disabled={playbackDisabled}
                onClick={() => onSeekBySeconds(-5)}
            >
                <SkipBack
                    data-icon="inline-start"
                    data-part="dashboard-player-control-icon"
                />
            </Button>
            <Button
                variant="default"
                size="icon-lg"
                type="button"
                aria-label={t(
                    isPlaying
                        ? "recordingDetail.player.pause"
                        : "recordingDetail.player.play",
                )}
                className={cn(
                    "size-11 shrink-0 rounded-full max-[640px]:size-10 shadow-[0_6px_16px_color-mix(in_srgb,var(--primary)_28%,transparent)] [&_svg]:size-[18px] [&_svg]:fill-current",
                    DASHBOARD_PLAYER_DISABLED_BUTTON_CLASS_NAME,
                )}
                data-playing={isPlaying ? "true" : "false"}
                data-control="dashboard-player-play"
                data-state={
                    playbackDisabled
                        ? "disabled"
                        : isPlaying
                          ? "playing"
                          : "paused"
                }
                disabled={playbackDisabled}
                onClick={onTogglePlayPause}
            >
                {isPlaying ? (
                    <Pause
                        data-icon="inline-start"
                        data-part="dashboard-player-control-icon"
                    />
                ) : (
                    <Play
                        data-icon="inline-start"
                        data-part="dashboard-player-control-icon"
                    />
                )}
            </Button>
            <Button
                variant="outline"
                size="icon"
                type="button"
                aria-label={t("recordingDetail.player.forwardFiveSeconds")}
                className={cn(
                    "shrink-0 rounded-full text-[var(--fg-secondary)] hover:text-foreground max-[640px]:size-8 [&_svg]:size-4 [&_svg]:fill-current",
                    DASHBOARD_PLAYER_DISABLED_BUTTON_CLASS_NAME,
                )}
                data-control="dashboard-player-forward"
                data-state={playerControlState}
                disabled={playbackDisabled}
                onClick={() => onSeekBySeconds(5)}
            >
                <SkipForward
                    data-icon="inline-start"
                    data-part="dashboard-player-control-icon"
                />
            </Button>
            <span
                className="contents max-[640px]:order-last max-[640px]:flex max-[640px]:basis-full max-[640px]:items-center max-[640px]:gap-2"
                data-part="dashboard-player-timeline"
            >
                <span
                    className={cn(
                        DASHBOARD_PLAYER_TIME_CLASS_NAME,
                        playbackDisabled &&
                            DASHBOARD_PLAYER_DISABLED_CLASS_NAME,
                    )}
                    data-part="dashboard-player-current-time"
                >
                    {playbackDisabled ? "—" : formatPlayerTime(currentTime)}
                </span>
                <DashboardPlayerSeekSlider
                    disabled={playbackDisabled}
                    onSeekToPercent={onSeekToPercent}
                    progress={progress}
                    progressPct={playerProgressPct}
                />
                <span
                    className={cn(
                        DASHBOARD_PLAYER_DURATION_CLASS_NAME,
                        playbackDisabled &&
                            DASHBOARD_PLAYER_DISABLED_CLASS_NAME,
                    )}
                    data-part="dashboard-player-duration"
                >
                    {playbackDisabled ? "—" : formatPlayerTime(duration)}
                </span>
            </span>
            <Button
                variant="ghost"
                size="sm"
                type="button"
                disabled={playbackDisabled}
                aria-label={t("recordingDetail.player.cyclePlaybackSpeed")}
                className={cn(
                    DASHBOARD_PLAYER_SPEED_CLASS_NAME,
                    DASHBOARD_PLAYER_DISABLED_BUTTON_CLASS_NAME,
                )}
                data-control="dashboard-player-speed"
                data-state={playerControlState}
                onClick={onCyclePlaybackSpeed}
            >
                {playbackSpeedLabel}
            </Button>
            <Popover
                open={volumePopoverOpen}
                onOpenChange={(open) => onVolumeOpenChange(open)}
            >
                <div
                    className="relative inline-flex"
                    data-part="dashboard-player-volume-anchor"
                >
                    <PopoverTrigger asChild>
                        <Button
                            variant="outline"
                            size="icon-sm"
                            type="button"
                            aria-label={t(
                                "recordingDetail.player.volumeLevel",
                                { volume },
                            )}
                            className={cn(
                                "size-[30px] shrink-0 rounded-full text-[var(--fg-secondary)] hover:text-foreground [&_svg]:size-4",
                                DASHBOARD_PLAYER_DISABLED_BUTTON_CLASS_NAME,
                            )}
                            aria-expanded={volumePopoverOpen}
                            title={t("recordingDetail.player.volumeLevel", {
                                volume,
                            })}
                            data-level={playerVolumeLevel(volume)}
                            data-control="dashboard-player-volume"
                            data-state={
                                playbackDisabled
                                    ? "disabled"
                                    : volumePopoverOpen
                                      ? "open"
                                      : "closed"
                            }
                            data-volume-state={
                                volumeMuted ? "muted" : "audible"
                            }
                            disabled={playbackDisabled}
                        >
                            {volumeMuted ? (
                                <VolumeX
                                    data-icon="inline-start"
                                    data-part="dashboard-player-control-icon"
                                />
                            ) : (
                                <Volume2
                                    data-icon="inline-start"
                                    data-part="dashboard-player-control-icon"
                                />
                            )}
                        </Button>
                    </PopoverTrigger>
                    <PopoverContent
                        align="end"
                        className="z-[var(--z-modal)] w-56 border-[var(--card-popover-border)] bg-[var(--card-popover-bg)] px-2.5 py-2 [box-shadow:var(--card-popover-shadow)]"
                        side="top"
                        sideOffset={8}
                        data-open={volumePopoverOpen ? "true" : "false"}
                        data-panel="dashboard-player-volume-popover"
                        data-state={volumePopoverOpen ? "open" : "closed"}
                        aria-label={t("recordingDetail.player.volume")}
                    >
                        <div
                            className="flex items-center gap-2"
                            data-part="dashboard-player-volume-row"
                        >
                            <Button
                                variant="ghost"
                                size="icon-sm"
                                type="button"
                                aria-label={t(
                                    "recordingDetail.player.toggleMute",
                                )}
                                data-control="dashboard-player-volume-mute"
                                data-state={volumeMuted ? "muted" : "audible"}
                                disabled={playbackDisabled}
                                onClick={onToggleMute}
                            >
                                {volumeMuted ? (
                                    <VolumeX
                                        data-icon="inline-start"
                                        data-part="dashboard-player-volume-icon"
                                    />
                                ) : (
                                    <Volume2
                                        data-icon="inline-start"
                                        data-part="dashboard-player-volume-icon"
                                    />
                                )}
                            </Button>
                            <Slider
                                className="min-w-[110px] flex-1"
                                min={0}
                                max={100}
                                step={1}
                                value={[volume]}
                                disabled={playbackDisabled}
                                data-control="dashboard-player-volume-slider"
                                data-state={playerControlState}
                                aria-label={t("recordingDetail.player.volume")}
                                onValueChange={(nextValue) =>
                                    onVolumeChange(nextValue[0] ?? volume)
                                }
                            />
                            <span
                                className="min-w-11 text-center tabular-nums text-muted-foreground"
                                data-part="dashboard-player-volume-value"
                            >
                                {volume}
                            </span>
                        </div>
                    </PopoverContent>
                </div>
            </Popover>
        </CardContent>
    );
}
