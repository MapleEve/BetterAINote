import type {
    SourceAction,
    SourceActionKind,
} from "@/features/data-sources/data-source-status";
import type { SourceProvider } from "@/lib/data-sources/catalog";
import {
    buildDataSourceSavePayload,
    type DataSourceDisplayState,
    type DataSourceFormField,
    type SecretDraftState,
} from "@/lib/data-sources/presentation";
import {
    DataSourceRequestError,
    disconnectDataSource,
    getDataSources,
    reconnectDataSource,
    runDataSourcesSync,
    saveDataSource,
    testDataSource,
} from "@/services/data-sources";

const DONE_ACTION_MS = 2600;

type ByProvider<T> = Partial<Record<SourceProvider, T>>;

/** The part of a source the form can change before it is saved. */
type SourceEdits = Pick<
    DataSourceDisplayState,
    "authMode" | "baseUrl" | "config" | "enabled"
>;

export interface DataSourcesSettingsState {
    actions: ByProvider<SourceAction>;
    edits: ByProvider<SourceEdits>;
    isLoading: boolean;
    loadFailed: boolean;
    savedSources: DataSourceDisplayState[];
    secretDrafts: SecretDraftState;
}

type SettleAction = (next: SourceAction | null) => void;

function omitProvider<T>(values: ByProvider<T>, provider: SourceProvider) {
    const { [provider]: _removed, ...rest } = values;
    return rest as ByProvider<T>;
}

/** Form, request and result state for one open data-source settings panel. */
export function createDataSourcesSettingsStore() {
    let state: DataSourcesSettingsState = {
        actions: {},
        edits: {},
        isLoading: true,
        loadFailed: false,
        savedSources: [],
        secretDrafts: {},
    };
    const listeners = new Set<() => void>();
    const actionIds: ByProvider<number> = {};
    /** Saved providers whose form still waits for the stored values. */
    const savedEdits = new Set<SourceProvider>();
    let issuedRequests = 0;
    let appliedRequest = 0;

    const setState = (update: Partial<DataSourcesSettingsState>) => {
        state = { ...state, ...update };
        for (const listener of listeners) listener();
    };

    /** Only the newest response wins, so a slow poll cannot undo a save. */
    const loadSources = async () => {
        issuedRequests += 1;
        const requestId = issuedRequests;
        const { sources } = await getDataSources();
        if (requestId > appliedRequest) {
            appliedRequest = requestId;
            const edits = [...savedEdits].reduce(omitProvider, state.edits);
            savedEdits.clear();
            setState({ edits, loadFailed: false, savedSources: sources });
        }
        return sources;
    };

    const refreshSources = async () => {
        setState({ isLoading: true });
        try {
            return await loadSources();
        } catch (error) {
            console.error("Failed to load data sources:", error);
            setState({ loadFailed: true });
            return null;
        } finally {
            setState({ isLoading: false });
        }
    };

    const beginAction = (
        provider: SourceProvider,
        action: SourceAction,
    ): SettleAction => {
        const id = (actionIds[provider] ?? 0) + 1;
        actionIds[provider] = id;
        setState({ actions: { ...state.actions, [provider]: action } });

        return (next) => {
            // A newer action on this provider owns the slot now.
            if (actionIds[provider] !== id) return;
            setState({
                actions: next
                    ? { ...state.actions, [provider]: next }
                    : omitProvider(state.actions, provider),
            });
        };
    };

    const finishAction = (settle: SettleAction, kind: SourceActionKind) => {
        settle({ kind, phase: "done" });
        setTimeout(() => settle(null), DONE_ACTION_MS);
    };

    const failAction = (
        settle: SettleAction,
        kind: SourceActionKind,
        error: unknown,
    ) => {
        console.error(`Data source ${kind} failed:`, error);
        settle({
            errorCode:
                error instanceof DataSourceRequestError ? error.code : null,
            kind,
            phase: "error",
        });
    };

    /** A reported failure no longer describes the form once it is edited. */
    const withoutActionError = (provider: SourceProvider) =>
        state.actions[provider]?.phase === "error"
            ? omitProvider(state.actions, provider)
            : state.actions;

    const updateSource = (
        provider: SourceProvider,
        updater: (source: DataSourceDisplayState) => DataSourceDisplayState,
    ) => {
        const saved = state.savedSources.find(
            (source) => source.provider === provider,
        );
        if (!saved) return;

        // Typed after the save: a late read-back must not discard it.
        savedEdits.delete(provider);
        const { authMode, baseUrl, config, enabled } = updater({
            ...saved,
            ...state.edits[provider],
        });
        setState({
            actions: withoutActionError(provider),
            edits: {
                ...state.edits,
                [provider]: { authMode, baseUrl, config, enabled },
            },
        });
    };

    const updateField = (
        source: DataSourceDisplayState,
        field: DataSourceFormField,
        value: string | boolean,
    ) => {
        if (field.target === "secret") {
            setState({
                actions: withoutActionError(source.provider),
                secretDrafts: {
                    ...state.secretDrafts,
                    [source.provider]: {
                        ...state.secretDrafts[source.provider],
                        [field.key]: String(value),
                    },
                },
            });
            return;
        }

        updateSource(source.provider, (current) =>
            field.target === "config"
                ? {
                      ...current,
                      config: { ...current.config, [field.key]: value },
                  }
                : { ...current, [field.key]: value },
        );
    };

    /** Runs a write, then drops this provider's draft; others keep theirs. */
    const runWrite = async (
        provider: SourceProvider,
        kind: SourceActionKind,
        write: () => Promise<unknown>,
    ) => {
        const settle = beginAction(provider, { kind, phase: "busy" });
        try {
            await write();
        } catch (error) {
            failAction(settle, kind, error);
            return false;
        }

        setState({ secretDrafts: omitProvider(state.secretDrafts, provider) });
        savedEdits.add(provider);
        await refreshSources();
        finishAction(settle, kind);
        return true;
    };

    const buildPayload = (source: DataSourceDisplayState) =>
        buildDataSourceSavePayload(source, state.secretDrafts, "zh-CN");

    return {
        disconnectSourceSettings: (source: DataSourceDisplayState) =>
            runWrite(source.provider, "disconnect", () =>
                disconnectDataSource({ provider: source.provider }),
            ),
        getState: () => state,
        loadSources,
        reconnectSourceSettings: (source: DataSourceDisplayState) =>
            runWrite(source.provider, "reconnect", () =>
                reconnectDataSource(buildPayload({ ...source, enabled: true })),
            ),
        refreshSources,
        /** Reports missing fields without contacting the server. */
        rejectAction: (provider: SourceProvider, kind: SourceActionKind) => {
            beginAction(provider, {
                errorCode: "missing-fields",
                kind,
                phase: "error",
            });
        },
        saveSourceSettings: (source: DataSourceDisplayState) =>
            runWrite(source.provider, "save", () =>
                saveDataSource(buildPayload(source)),
            ),
        subscribe: (listener: () => void) => {
            listeners.add(listener);
            return () => {
                listeners.delete(listener);
            };
        },
        syncSource: async (source: DataSourceDisplayState) => {
            const settle = beginAction(source.provider, {
                kind: "sync",
                phase: "busy",
            });
            let failure: unknown = null;
            try {
                await runDataSourcesSync();
            } catch (error) {
                failure = error;
            }

            const sources = await loadSources().catch(() => null);
            const next = sources?.find(
                (candidate) => candidate.provider === source.provider,
            );
            // The request covers every source, so it can fail because of
            // another one. This source's own state tells whether it was read.
            const wasRead =
                next !== undefined &&
                next.lastSyncFinishedAt !== source.lastSyncFinishedAt;
            if (failure && !wasRead && next?.syncStatus !== "syncing") {
                failAction(settle, "sync", failure);
            } else {
                settle(null);
            }
        },
        testSourceSettings: async (source: DataSourceDisplayState) => {
            const settle = beginAction(source.provider, {
                kind: "test",
                phase: "busy",
            });
            try {
                await testDataSource(
                    buildPayload({ ...source, enabled: true }),
                );
                finishAction(settle, "test");
                return true;
            } catch (error) {
                failAction(settle, "test", error);
                return false;
            }
        },
        updateField,
        updateSource,
    };
}
