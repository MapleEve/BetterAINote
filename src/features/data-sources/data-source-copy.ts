import {
    getSourceActionBusyLabel,
    type SourceAction,
    type SourceStatus,
} from "@/features/data-sources/data-source-status";

/** What the status pill shows: a running action wins over the saved state. */
export function getDisplayedStatus(
    status: SourceStatus,
    action: SourceAction | null,
    isZh: boolean,
) {
    if (action?.phase === "busy") {
        return {
            busy: true,
            label: getSourceActionBusyLabel(action.kind, isZh),
            tone: "info" as const,
        };
    }

    return {
        busy: status.state === "syncing",
        label: status.label,
        tone: status.tone,
    };
}

/** Title, explanation and button of the row that signs a source in. */
export function getReconnectCopy(status: SourceStatus, isZh: boolean) {
    if (status.state === "needs-setup") {
        return isZh
            ? [
                  "连接来源",
                  "验证上面填写的信息，通过后保存并启用同步",
                  "保存并连接",
              ]
            : [
                  "Connect source",
                  "Verify the details above, then save and enable syncing.",
                  "Save and connect",
              ];
    }

    if (status.state === "paused") {
        return isZh
            ? ["重新启用", "验证登录信息，通过后恢复后台读取", "重新启用"]
            : [
                  "Enable again",
                  "Verify the sign-in details, then resume background reads.",
                  "Enable",
              ];
    }

    if (status.state === "expired") {
        return isZh
            ? ["重新登录", "用上面填写的新登录信息替换已过期的会话", "重新登录"]
            : [
                  "Sign in again",
                  "Replace the expired session with the new details above.",
                  "Sign in again",
              ];
    }

    return isZh
        ? ["重新连接", "重新验证当前登录信息，并清除上次同步的错误", "重新连接"]
        : [
              "Reconnect",
              "Verify the current sign-in details and clear the last sync error.",
              "Reconnect",
          ];
}

export function formatSyncInterval(intervalSeconds: number, isZh: boolean) {
    const minutes = Math.max(1, Math.round(intervalSeconds / 60));
    return isZh
        ? `每 ${minutes} 分钟读取一次新录音`
        : `Read new recordings every ${minutes} ${minutes === 1 ? "minute" : "minutes"}`;
}
