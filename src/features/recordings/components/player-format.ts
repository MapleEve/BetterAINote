function pad2(value: number) {
    return String(value).padStart(2, "0");
}

export function formatPlayerDate(value: string) {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return value;
    return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())} · ${pad2(date.getHours())}:${pad2(date.getMinutes())}`;
}

/** Takes seconds, as the audio element reports them. */
export function formatPlayerTime(value: number) {
    const seconds = Math.floor(value);
    if (!Number.isFinite(seconds) || seconds <= 0) return "0:00";
    return `${Math.floor(seconds / 60)}:${pad2(seconds % 60)}`;
}
