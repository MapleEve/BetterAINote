import type { RecordingTag } from "@/lib/recording-tags";

export const TAGS = {
    customer: { color: "red", icon: "heart", id: "3", name: "重要客户" },
    followUp: { color: "orange", icon: "clock", id: "4", name: "待跟进" },
    oneOnOne: { color: "blue", icon: "user", id: "2", name: "1on1" },
    weekly: { color: "purple", icon: "grid", id: "1", name: "产品周会" },
} satisfies Record<string, RecordingTag>;
