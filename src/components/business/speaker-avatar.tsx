import { cn } from "@/lib/utils";
import styles from "./speaker-avatar.module.css";

const TONES = ["steel", "info", "success", "warning", "rose"] as const;

export type SpeakerTone = (typeof TONES)[number] | "unknown";

/** Speakers keep the colour of their first appearance in the recording. */
export function speakerToneAt(index: number): SpeakerTone {
    return TONES[index % TONES.length] ?? "steel";
}

export function speakerInitial(name: string, fallback = "?") {
    const trimmed = name.trim();
    const generic = trimmed.match(/^(?:speaker|说话人)[\s_-]*(\d+)$/i);
    return generic?.[1] ?? Array.from(trimmed)[0] ?? fallback;
}

export function SpeakerAvatar({
    fallback,
    name,
    size = "md",
    tone = "steel",
}: {
    fallback?: string;
    name: string;
    /** `row` is the bolder one in a list of saved speakers. */
    size?: "md" | "row";
    tone?: SpeakerTone;
}) {
    return (
        <span
            aria-hidden="true"
            data-slot="speaker-avatar"
            data-tone={tone}
            className={cn(
                styles.avatar,
                styles[tone],
                size === "row" && styles.row,
            )}
        >
            {speakerInitial(name, fallback)}
        </span>
    );
}
