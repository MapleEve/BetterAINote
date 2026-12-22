import type {
    DataSourceDisplayState,
    DataSourceFormField,
} from "@/lib/data-sources/presentation";

export type SourceActionKind =
    | "disconnect"
    | "reconnect"
    | "save"
    | "sync"
    | "test";

/** The latest thing the user asked one provider to do. */
export interface SourceAction {
    errorCode?: string | null;
    kind: SourceActionKind;
    phase: "busy" | "done" | "error";
}

export type SourceTone = "err" | "info" | "neu" | "ok" | "warn";

export type SourceStatusState =
    | "connected"
    | "connected-empty"
    | "error"
    | "expired"
    | "import-unavailable"
    | "needs-setup"
    | "paused"
    | "permission"
    | "planned"
    | "syncing";

export interface SourceStatus {
    description: string;
    label: string;
    state: SourceStatusState;
    title: string;
    tone: SourceTone;
}

export function hasSavedSecrets(source: DataSourceDisplayState) {
    return Object.values(source.secretsConfigured).some(Boolean);
}

/** Describes what is stored; unsaved form edits never change it. */
export function getSourceStatus(
    source: DataSourceDisplayState,
    isZh: boolean,
): SourceStatus {
    if (source.runtimeStatus === "planned") {
        return {
            description: isZh
                ? "该来源还在准备中，当前不能启用、测试或保存。"
                : "This source is still being prepared and cannot be enabled, tested, or saved yet.",
            label: isZh ? "即将支持" : "Planned",
            state: "planned",
            title: isZh ? "即将支持" : "Coming soon",
            tone: "neu",
        };
    }

    if (hasSavedSecrets(source) && !source.enabled) {
        return {
            description: isZh
                ? "登录信息已保留，但 BetterAINote 不会读取任何新录音。"
                : "Sign-in details are kept, but no new recordings are read.",
            label: isZh ? "同步已暂停" : "Paused",
            state: "paused",
            title: isZh ? "同步已暂停" : "Sync is paused",
            tone: "neu",
        };
    }

    if (source.syncStatus === "syncing") {
        return {
            description: isZh
                ? "正在从该来源读取新录音，完成后会自动更新。"
                : "Reading new recordings from this source. This updates when it finishes.",
            label: isZh ? "同步中" : "Syncing",
            state: "syncing",
            title: isZh ? "正在拉取最新录音" : "Fetching recordings",
            tone: "info",
        };
    }

    if (source.connectionStatus === "expired") {
        return {
            description: isZh
                ? "来源拒绝了已保存的登录信息。填写新的登录信息后重新登录，同步会自动继续。"
                : "The source refused the saved sign-in details. Enter new ones and sign in again to resume syncing.",
            label: isZh ? "需要重新登录" : "Re-auth required",
            state: "expired",
            title: isZh ? "登录已过期" : "Sign-in expired",
            tone: "warn",
        };
    }

    if (source.syncStatus === "error") {
        return source.lastSyncError === "permission-denied"
            ? {
                  description: isZh
                      ? "当前来源没有读取新录音所需的权限，请更新授权后重试。"
                      : "This source does not have permission to read new recordings. Update its authorization and try again.",
                  label: isZh ? "需要授权" : "Permission required",
                  state: "permission",
                  title: isZh ? "需要授权" : "Permission required",
                  tone: "err",
              }
            : {
                  description: isZh
                      ? "上次没有读取成功。可以直接重试；仍然失败时请检查登录信息。"
                      : "The last read did not finish. Try again, and check the sign-in details if it keeps failing.",
                  label: isZh ? "同步失败" : "Sync failed",
                  state: "error",
                  title: isZh ? "同步失败" : "Sync failed",
                  tone: "err",
              };
    }

    if (source.connected) {
        if (!source.capabilities.workerSync) {
            return {
                description: isZh
                    ? "当前登录方式只能验证连接，还不能导入录音。需要导入时请改用开放平台授权。"
                    : "This sign-in method can only be verified; it cannot import recordings yet. Use Open Platform authorization to import.",
                label: isZh ? "已连接" : "Connected",
                state: "import-unavailable",
                title: isZh ? "暂不能导入录音" : "Import unavailable",
                tone: "ok",
            };
        }

        if (source.recordingCount === 0) {
            return {
                description: isZh
                    ? "连接没问题，但目前还没有读到录音。录制新内容后会在下次同步时出现。"
                    : "The connection works, but there are no recordings yet. New ones appear after the next sync.",
                label: isZh ? "已连接" : "Connected",
                state: "connected-empty",
                title: isZh
                    ? "已连接但目前没有录音"
                    : "Connected, no recordings yet",
                tone: "ok",
            };
        }

        return {
            description: isZh
                ? "该来源可以导入录音。"
                : "This source can import recordings.",
            label: isZh ? "已连接" : "Connected",
            state: "connected",
            title: isZh ? "已连接" : "Connected",
            tone: "ok",
        };
    }

    const twoPaths = source.authModes.length > 1;
    return {
        description: twoPaths
            ? isZh
                ? "没有企业管理员权限时，可以先用网页登录信息验证连接。"
                : "Without workspace admin access, you can verify the connection with web sign-in details."
            : isZh
              ? "填好下面的登录信息，再点「保存并连接」。"
              : "Fill in the sign-in details below, then save and connect.",
        label: isZh ? "待设置" : "Not configured",
        state: "needs-setup",
        title: twoPaths
            ? isZh
                ? "选择适合你的登录方式"
                : "Choose a sign-in method"
            : isZh
              ? "尚未连接"
              : "Not connected yet",
        tone: "neu",
    };
}

const BUSY_LABELS: Record<SourceActionKind, { en: string; zh: string }> = {
    disconnect: { en: "Disconnecting", zh: "断开中" },
    reconnect: { en: "Connecting", zh: "连接中" },
    save: { en: "Saving", zh: "保存中" },
    sync: { en: "Syncing", zh: "同步中" },
    test: { en: "Testing", zh: "测试中" },
};

export function getSourceActionBusyLabel(
    kind: SourceActionKind,
    isZh: boolean,
) {
    return isZh ? BUSY_LABELS[kind].zh : BUSY_LABELS[kind].en;
}

const FAILED_LABELS: Record<SourceActionKind, { en: string; zh: string }> = {
    disconnect: { en: "Disconnect failed", zh: "断开失败" },
    reconnect: { en: "Connect failed", zh: "连接失败" },
    save: { en: "Save failed", zh: "保存失败" },
    sync: { en: "Sync failed", zh: "同步失败" },
    test: { en: "Test failed", zh: "测试失败" },
};

/** Short enough for a provider card, where the full message has no room. */
export function getSourceActionFailedLabel(
    kind: SourceActionKind,
    isZh: boolean,
) {
    return isZh ? FAILED_LABELS[kind].zh : FAILED_LABELS[kind].en;
}

const ERROR_TITLES: Record<SourceActionKind, { en: string; zh: string }> = {
    disconnect: { en: "Disconnect failed", zh: "断开连接失败" },
    reconnect: { en: "Connection failed", zh: "连接失败" },
    save: { en: "Save failed", zh: "保存失败" },
    sync: { en: "Sync did not start", zh: "未能开始同步" },
    test: { en: "Connection test failed", zh: "连接测试失败" },
};

const ERROR_DESCRIPTIONS: Record<string, { en: string; zh: string }> = {
    "connection-rejected": {
        en: "The source refused these sign-in details. Update them and try again.",
        zh: "来源拒绝了这份登录信息，请更新后重试。",
    },
    "connection-unreachable": {
        en: "The source did not respond. Check the network or try again later.",
        zh: "暂时连不上来源服务，请检查网络或稍后重试。",
    },
    "database-locked": {
        en: "The local database is busy. Try again in a moment.",
        zh: "本地数据库正忙，请稍后重试。",
    },
    "invalid-base-url": {
        en: "Enter a valid service address.",
        zh: "请填写有效的服务地址。",
    },
    "invalid-connection": {
        en: "The source did not return the expected response. Check the sign-in details and the site version.",
        zh: "来源没有返回预期的结果，请检查登录信息和站点版本。",
    },
    "missing-org-candidates": {
        en: "No organization was found automatically. Enter the organization ID under Advanced options.",
        zh: "没有自动识别到组织，请在高级选项中填写组织 ID。",
    },
    "missing-secret": {
        en: "Add the required sign-in details first.",
        zh: "请先补齐登录信息。",
    },
    "multiple-org-candidates": {
        en: "This account has several organizations. Enter the organization ID under Advanced options.",
        zh: "这个账号下有多个组织，请在高级选项中填写组织 ID。",
    },
    "org-auto-detect-failed": {
        en: "The organization could not be detected. Check the site version and sign-in details, or enter the organization ID.",
        zh: "无法自动识别组织，请检查站点版本和登录信息，或填写组织 ID。",
    },
};

const DRAFT_ACTIONS: readonly SourceActionKind[] = ["reconnect", "save"];

/** Title and explanation for a finished action, or null when none is due. */
export function getSourceActionMessage(
    action: SourceAction | null,
    isZh: boolean,
) {
    if (!action || action.phase === "busy") return null;
    const pick = (text: { en: string; zh: string }) =>
        isZh ? text.zh : text.en;

    if (action.phase === "error") {
        if (action.errorCode === "missing-fields") {
            return {
                description: isZh
                    ? action.kind === "test"
                        ? "请先补齐登录信息，再测试连接。"
                        : "请先补齐登录信息，再保存并连接。"
                    : "Add the required sign-in details first.",
                title: isZh ? "信息不完整" : "Missing details",
                tone: "err" as const,
            };
        }

        const reason = pick(
            ERROR_DESCRIPTIONS[action.errorCode ?? ""] ?? {
                en: "Try again later.",
                zh: "请稍后重试。",
            },
        );
        const kept = DRAFT_ACTIONS.includes(action.kind)
            ? isZh
                ? "已填写的内容没有丢失。"
                : " What you entered is still here."
            : "";
        return {
            description: `${reason}${kept}`,
            title: pick(ERROR_TITLES[action.kind]),
            tone: "err" as const,
        };
    }

    if (action.kind === "test") {
        return {
            description: isZh
                ? "测试不会保存当前填写的内容。"
                : "Testing does not save what you entered.",
            title: isZh ? "连接测试通过" : "Connection test passed",
            tone: "ok" as const,
        };
    }

    return null;
}

/** Fields the server can do without. */
export function isOptionalSourceField(field: DataSourceFormField) {
    return ["source-app-id", "source-org-id", "source-web-token"].includes(
        field.id,
    );
}

export function getMissingSourceFields(
    source: DataSourceDisplayState,
    fields: DataSourceFormField[],
) {
    return fields.filter((field) => {
        if (
            isOptionalSourceField(field) ||
            field.readOnly ||
            field.kind === "switch" ||
            field.kind === "select"
        ) {
            return false;
        }

        if (field.target === "secret" && source.secretsConfigured[field.key]) {
            return false;
        }

        return !String(field.value ?? "").trim();
    });
}
