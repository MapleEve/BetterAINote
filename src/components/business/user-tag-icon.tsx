import {
    BookOpen,
    Clock3,
    FileText,
    Flag,
    Heart,
    LayoutGrid,
    Lightbulb,
    type LucideIcon,
    type LucideProps,
    MessageSquare,
    Mic,
    Star,
    Tag,
    User,
} from "lucide-react";
import type { RecordingTagIcon } from "@/lib/recording-tags";

const USER_TAG_ICONS: Record<RecordingTagIcon, LucideIcon> = {
    grid: LayoutGrid,
    user: User,
    heart: Heart,
    clock: Clock3,
    tag: Tag,
    star: Star,
    dialog: MessageSquare,
    flag: Flag,
    book: BookOpen,
    bulb: Lightbulb,
    file: FileText,
    mic: Mic,
};

export function UserTagIcon({
    icon,
    ...props
}: { icon: RecordingTagIcon } & LucideProps) {
    const Icon = USER_TAG_ICONS[icon] ?? Tag;
    return <Icon aria-hidden="true" focusable="false" {...props} />;
}
