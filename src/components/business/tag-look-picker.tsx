import { PickerGroup } from "@/components/ui/picker-group";
import {
    RECORDING_TAG_COLORS,
    RECORDING_TAG_ICONS,
    type RecordingTagColor,
    type RecordingTagIcon,
} from "@/lib/recording-tags";
import styles from "./tag-look-picker.module.css";
import { UserTagIcon } from "./user-tag-icon";

const COLORS: Record<RecordingTagColor, string> = {
    blue: "var(--tag-blue)",
    green: "var(--tag-green)",
    orange: "var(--tag-amber)",
    purple: "var(--tag-violet)",
    red: "var(--tag-rose)",
    slate: "var(--tag-slate)",
};

export type TagLookPickerProps = {
    color: RecordingTagColor;
    disabled?: boolean;
    icon: RecordingTagIcon;
    labels: {
        color: string;
        colors: Record<RecordingTagColor, string>;
        icon: string;
        icons: Record<RecordingTagIcon, string>;
    };
    onColorChange: (color: RecordingTagColor) => void;
    onIconChange: (icon: RecordingTagIcon) => void;
    /** `rows` sits under the name field, `cards` has room of its own. */
    variant?: "rows" | "cards";
};

/** Colour and icon of a tag. */
export function TagLookPicker({
    color,
    disabled,
    icon,
    labels,
    onColorChange,
    onIconChange,
    variant = "rows",
}: TagLookPickerProps) {
    const size = variant === "cards" ? "md" : "sm";
    return (
        <>
            <div className={styles[variant]}>
                <span className={styles.label}>{labels.color}</span>
                <PickerGroup
                    aria-label={labels.color}
                    disabled={disabled}
                    items={RECORDING_TAG_COLORS.map((value) => ({
                        color: COLORS[value],
                        label: labels.colors[value],
                        value,
                    }))}
                    onValueChange={onColorChange}
                    size={size}
                    value={color}
                />
            </div>
            <div className={styles[variant]}>
                <span className={styles.label}>{labels.icon}</span>
                <PickerGroup
                    aria-label={labels.icon}
                    className={variant === "cards" ? styles.grid : undefined}
                    disabled={disabled}
                    items={RECORDING_TAG_ICONS.map((value) => ({
                        icon: <UserTagIcon icon={value} />,
                        label: labels.icons[value],
                        value,
                    }))}
                    onValueChange={onIconChange}
                    size={size}
                    value={icon}
                />
            </div>
        </>
    );
}
