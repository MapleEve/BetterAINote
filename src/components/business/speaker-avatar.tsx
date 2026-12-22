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
    tone = "steel",
}: {
    fallback?: string;
    name: string;
    tone?: SpeakerTone;
}) {
    return (
        <span
            aria-hidden="true"
            data-slot="speaker-avatar"
            data-tone={tone}
            className={cn(styles.avatar, styles[tone])}
        >
            {speakerInitial(name, fallback)}
        </span>
    );
}
