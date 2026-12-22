"use client";

import {
    AlertCircle,
    CheckCircle2,
    Info,
    RotateCw,
    TriangleAlert,
} from "lucide-react";
import {
    type ComponentProps,
    type ReactNode,
    type Ref,
    useEffect,
    useRef,
    useState,
} from "react";
import { useLanguage } from "@/components/language-provider";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
    Empty,
    EmptyDescription,
    EmptyHeader,
    EmptyTitle,
} from "@/components/ui/empty";
import { FieldGroup } from "@/components/ui/field";
import { Select } from "@/components/ui/select";
import { Separator } from "@/components/ui/separator";
import { Spinner } from "@/components/ui/spinner";
import { Switch } from "@/components/ui/switch";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { DataSourceFieldControl } from "@/features/data-sources/data-source-field-control";
import {
    getMissingSourceFields,
    getSourceActionBusyLabel,
    getSourceActionFailedLabel,
    getSourceActionMessage,
    getSourceStatus,
    hasSavedSecrets,
    type SourceAction,
    type SourceStatus,
    type SourceTone,
} from "@/features/data-sources/data-source-status";
import { useDataSourcesSettings } from "@/features/data-sources/use-data-sources-settings";
import { useSettingsSectionBusy } from "@/features/settings/components/settings-busy-context";
import {
    SettingsActionButton,
    SettingsActions,
    SettingsRow,
} from "@/features/settings/components/settings-section-primitives";
import { useSyncSettingsStore } from "@/features/settings/sync-settings-store";
import {
    isSourceProvider,
    type SourceAuthMode,
    type SourceProvider,
} from "@/lib/data-sources/catalog";
import {
    type DataSourceDisplayState,
    type DataSourceFormField,
    getProviderFormFields,
    getProviderServiceAddressDisplay,
    getSourceAuthModeDisplayLabel,
    getSourceProviderSettingsLabel,
    getSourceProviderStatusHint,
    providerUsesCustomServerSelector,
} from "@/lib/data-sources/presentation";
import {
    readBrowserStorage,
    writeBrowserStorage,
} from "@/lib/platform/browser-shell";
import { cn } from "@/lib/utils";

const SETTINGS_DATA_SOURCE_PROVIDER_STORAGE_KEY =
    "settings-data-source-provider";
const SOURCE_PROVIDER_DETAIL_ID = "data-source-provider-detail";
const SOURCE_OPEN_PLATFORM_AUTH_MODE =
    "oauth-device-flow" satisfies SourceAuthMode;

const PROVIDER_ASSET_PATHS: Partial<Record<SourceProvider, string>> = {
    "dingtalk-a1": "/assets/sources/dingtalk.svg",
    ticnote: "/assets/sources/ticnote.png",
    plaud: "/assets/sources/plaud.png",
    "feishu-minutes": "/assets/sources/feishu.jpeg",
};

function SourceStatusBadge({
    busy,
    className,
    label,
    muted = false,
    providerName,
    tone,
    ...props
}: {
    busy: boolean;
    label: string;
    /** Greys the pill out for sources that are not running. */
    muted?: boolean;
    providerName: string;
    tone: SourceTone;
} & Omit<ComponentProps<typeof Badge>, "children">) {
    return (
        <Badge
            variant="outline"
            role="status"
            aria-label={`${providerName}: ${label}`}
            className={cn(
                "border-border bg-muted font-semibold text-[var(--fg-secondary)]",
                !muted &&
                    tone === "ok" &&
                    "border-[var(--signal-success)]/30 bg-[var(--signal-success)]/14 text-[var(--signal-success)]",
                !muted &&
                    tone === "info" &&
                    "border-[var(--signal-info)]/30 bg-[var(--signal-info)]/14 text-[var(--signal-info)]",
                !muted &&
                    tone === "warn" &&
                    "border-[var(--signal-warning)]/32 bg-[var(--signal-warning)]/18 text-[color-mix(in_oklab,var(--signal-warning)_60%,var(--foreground))]",
                !muted &&
                    tone === "err" &&
                    "border-destructive/30 bg-destructive/14 text-destructive",
                className,
            )}
            {...props}
        >
            <span
                aria-hidden="true"
                className={cn(
                    "size-[5px] flex-none rounded-full bg-current",
                    busy && "motion-safe:animate-pulse",
                )}
            />
            {label}
        </Badge>
    );
}

function getDisplayedStatus(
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

function DataSourceProviderTile({
    action,
    isSelected,
    onSelect,
    source,
}: {
    action: SourceAction | null;
    isSelected: boolean;
    onSelect: () => void;
    source: DataSourceDisplayState;
}) {
    const { language } = useLanguage();
    const isZh = language === "zh-CN";
    const displayName = getSourceProviderSettingsLabel(
        source.provider,
        language,
    );
    const status = getSourceStatus(source, isZh);
    // The card has to say so itself when its own detail pane is not open.
    const failed =
        action?.phase === "error" && action.errorCode !== "missing-fields";
    const displayed = failed
        ? {
              busy: false,
              label: getSourceActionFailedLabel(action.kind, isZh),
              tone: "err" as const,
          }
        : getDisplayedStatus(status, action, isZh);
    const assetPath = PROVIDER_ASSET_PATHS[source.provider];
    const isDim =
        !failed &&
        !displayed.busy &&
        ["expired", "needs-setup", "paused", "planned"].includes(status.state);

    return (
        <Button
            type="button"
            variant="ghost"
            size="default"
            className={cn(
                "grid h-auto w-full grid-cols-[28px_minmax(0,1fr)_auto] items-center justify-start gap-2.5 rounded-[10px] border border-transparent p-2.5 text-left whitespace-normal hover:bg-foreground/5",
                isSelected &&
                    "border-border bg-card shadow-xs hover:bg-card dark:bg-foreground/6 dark:shadow-none dark:hover:bg-foreground/6",
            )}
            aria-controls={SOURCE_PROVIDER_DETAIL_ID}
            aria-pressed={isSelected}
            onClick={onSelect}
        >
            <span
                className={cn(
                    "flex size-7 shrink-0 items-center justify-center overflow-hidden rounded-[7px] border border-border bg-white text-black",
                    isDim && "opacity-55",
                )}
            >
                {assetPath ? (
                    // biome-ignore lint/performance/noImgElement: Provider cards render fixed local marks directly.
                    <img
                        src={assetPath}
                        alt=""
                        aria-hidden="true"
                        className={cn(
                            "block size-full object-contain",
                            ["feishu-minutes", "plaud"].includes(
                                source.provider,
                            ) && "object-cover",
                        )}
                    />
                ) : (
                    <span aria-hidden="true">讯</span>
                )}
            </span>
            <span className="flex min-w-0 flex-col gap-0.5">
                <span
                    className={cn(
                        "font-sans text-[13px] leading-4 font-semibold",
                        isDim && "text-muted-foreground",
                    )}
                >
                    {displayName}
                </span>
                <span className="font-mono text-[11.5px] leading-4 font-medium text-muted-foreground">
                    {getSourceProviderStatusHint(source, language) ??
                        (isZh ? "录音来源" : "Recording source")}
                </span>
            </span>
            <SourceStatusBadge
                busy={displayed.busy}
                className="h-[18px] justify-self-end px-[7px] text-[10.5px]"
                label={displayed.label}
                muted={isDim}
                providerName={displayName}
                tone={displayed.tone}
            />
        </Button>
    );
}

function SourceBanner({
    action,
    description,
    title,
    tone,
}: {
    action?: ReactNode;
    description: string;
    title: string;
    tone: SourceTone;
}) {
    const Icon =
        tone === "err"
            ? AlertCircle
            : tone === "warn"
              ? TriangleAlert
              : tone === "ok"
                ? CheckCircle2
                : Info;

    return (
        <Alert
            layout="inline"
            role={tone === "err" ? "alert" : "status"}
            aria-label={title}
            aria-live={tone === "err" ? "assertive" : "polite"}
            className={cn(
                "mb-4 flex-wrap gap-3 rounded-[10px] px-3.5 py-3 text-foreground",
                tone === "err" && "border-destructive/26 bg-destructive/8",
                tone === "warn" &&
                    "border-[var(--signal-warning)]/30 bg-[var(--signal-warning)]/10",
                tone === "ok" &&
                    "border-[var(--signal-success)]/26 bg-[var(--signal-success)]/8",
                (tone === "info" || tone === "neu") &&
                    "border-[var(--signal-info)]/26 bg-[var(--signal-info)]/8",
            )}
        >
            <Icon
                aria-hidden="true"
                className={cn(
                    "size-4 flex-none",
                    tone === "err" && "text-destructive!",
                    tone === "warn" && "text-[var(--signal-warning)]!",
                    tone === "ok" && "text-[var(--signal-success)]!",
                    (tone === "info" || tone === "neu") &&
                        "text-[var(--signal-info)]!",
                )}
            />
            <div className="min-w-0 flex-1 basis-48">
                <AlertTitle className="line-clamp-none text-[13px] font-semibold">
                    {title}
                </AlertTitle>
                <AlertDescription className="mt-0.5 text-xs text-muted-foreground">
                    {description}
                </AlertDescription>
            </div>
            {action}
        </Alert>
    );
}

/** Dashed note closing the detail pane for sources with nothing to import. */
function SourceNote({ description, title }: Record<string, string>) {
    return (
        <Empty className="mt-4 flex-none rounded-[10px] border border-dashed border-border p-[18px] md:p-[18px]">
            <EmptyHeader>
                <EmptyTitle className="text-[13px]">{title}</EmptyTitle>
                <EmptyDescription className="text-xs">
                    {description}
                </EmptyDescription>
            </EmptyHeader>
        </Empty>
    );
}

function SourceAuthModePicker({
    disabled,
    onChange,
    source,
}: {
    disabled: boolean;
    onChange: (mode: string) => void;
    source: DataSourceDisplayState;
}) {
    const { language } = useLanguage();
    const isZh = language === "zh-CN";

    return (
        <ToggleGroup
            aria-label={isZh ? "选择登录方式" : "Select auth mode"}
            disabled={disabled}
            onValueChange={(mode) => {
                if (mode) onChange(mode);
            }}
            className="mb-[18px] grid w-full grid-cols-1 items-stretch sm:grid-cols-2"
            spacing={2}
            type="single"
            value={source.authMode}
            variant="outline"
        >
            {source.authModes.map((mode) => {
                const isOpenPlatform = mode === SOURCE_OPEN_PLATFORM_AUTH_MODE;

                return (
                    <ToggleGroupItem
                        key={mode}
                        disabled={disabled}
                        className="h-auto flex-col items-start justify-start gap-1 rounded-[10px] bg-card px-3.5 py-3 text-left whitespace-normal data-[state=on]:border-primary/55 data-[state=on]:bg-card data-[state=on]:ring-3 data-[state=on]:ring-primary/14 dark:bg-foreground/4 dark:data-[state=on]:bg-foreground/4"
                        value={mode}
                    >
                        <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px] font-semibold text-foreground">
                            {getSourceAuthModeDisplayLabel(mode, language)}
                            <Badge
                                variant="outline"
                                className={cn(
                                    "rounded-[4px] bg-muted px-1.5 font-mono text-[10px] text-muted-foreground",
                                    isOpenPlatform &&
                                        "border-primary/30 bg-primary/14 text-primary",
                                )}
                            >
                                {isOpenPlatform
                                    ? isZh
                                        ? "推荐"
                                        : "Recommended"
                                    : isZh
                                      ? "个人"
                                      : "Personal"}
                            </Badge>
                        </span>
                        <span className="text-[11.5px] leading-normal font-medium text-muted-foreground">
                            {isOpenPlatform
                                ? isZh
                                    ? "使用企业应用的授权信息，可以导入录音。"
                                    : "Uses your workspace app's authorization and can import recordings."
                                : isZh
                                  ? "使用个人网页登录信息，目前只能验证连接，不能导入录音。"
                                  : "Uses your own web sign-in. It can be verified but cannot import recordings yet."}
                        </span>
                    </ToggleGroupItem>
                );
            })}
        </ToggleGroup>
    );
}

function getReconnectCopy(status: SourceStatus, isZh: boolean) {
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

function formatSyncInterval(intervalSeconds: number, isZh: boolean) {
    const minutes = Math.max(1, Math.round(intervalSeconds / 60));
    return isZh
        ? `每 ${minutes} 分钟读取一次新录音`
        : `Read new recordings every ${minutes} ${minutes === 1 ? "minute" : "minutes"}`;
}

export function DataSourcesSection({
    scrollRef,
}: {
    scrollRef?: Ref<HTMLDivElement>;
}) {
    const { language } = useLanguage();
    const isZh = language === "zh-CN";
    const {
        actions,
        disconnectSourceSettings,
        isLoading,
        loadFailed,
        orderedSavedSources,
        orderedSources,
        reconnectSourceSettings,
        refreshSources,
        rejectAction,
        saveSourceSettings,
        secretDrafts,
        syncSource,
        testSourceSettings,
        updateField,
        updateSource,
    } = useDataSourcesSettings();
    const { settings: syncSettings } = useSyncSettingsStore();
    const [selectedProvider, setSelectedProvider] =
        useState<SourceProvider | null>(null);
    const restoredProviderRef = useRef(false);
    const providerDetailRef = useRef<HTMLElement | null>(null);

    const selectedSource =
        orderedSources.find((source) => source.provider === selectedProvider) ??
        orderedSources[0] ??
        null;
    const savedSource =
        orderedSavedSources.find(
            (source) => source.provider === selectedSource?.provider,
        ) ?? null;

    // A running sync continues on the server, so it does not hold the dialog.
    useSettingsSectionBusy(
        "data-sources",
        Object.values(actions).some(
            (action) => action?.phase === "busy" && action.kind !== "sync",
        ),
    );

    useEffect(() => {
        if (orderedSources.length === 0) return;

        if (!restoredProviderRef.current) {
            restoredProviderRef.current = true;
            const storedProvider = readBrowserStorage(
                SETTINGS_DATA_SOURCE_PROVIDER_STORAGE_KEY,
            );

            if (
                isSourceProvider(storedProvider) &&
                orderedSources.some(
                    (source) => source.provider === storedProvider,
                )
            ) {
                setSelectedProvider(storedProvider);
                return;
            }
        }

        if (!selectedProvider) setSelectedProvider(orderedSources[0].provider);
    }, [orderedSources, selectedProvider]);

    useEffect(() => {
        if (!selectedProvider) return;
        writeBrowserStorage(
            SETTINGS_DATA_SOURCE_PROVIDER_STORAGE_KEY,
            selectedProvider,
        );
    }, [selectedProvider]);

    useEffect(() => {
        if (!selectedSource?.provider) return;
        const node = providerDetailRef.current;
        if (!node) return;
        node.scrollTop = 0;
        node.scrollLeft = 0;
    }, [selectedSource?.provider]);

    const loadErrorAlert = loadFailed ? (
        <Alert variant="destructiveSoft" density="comfortable" className="mb-4">
            <AlertCircle aria-hidden="true" />
            <AlertTitle>{isZh ? "加载失败" : "Load failed"}</AlertTitle>
            <AlertDescription>
                <span>
                    {isZh
                        ? "没有读到数据源状态，请重试。"
                        : "Data source status could not be loaded. Try again."}
                </span>
                <Button
                    type="button"
                    variant="default"
                    size="sm"
                    className="mt-3 flex"
                    disabled={isLoading}
                    onClick={() => void refreshSources()}
                >
                    <RotateCw data-icon="inline-start" aria-hidden="true" />
                    {isZh ? "重试" : "Retry"}
                </Button>
            </AlertDescription>
        </Alert>
    ) : null;

    const providerDetailTitleId = selectedSource
        ? `data-source-${selectedSource.provider}-title`
        : undefined;
    const selectedAction = selectedSource
        ? (actions[selectedSource.provider] ?? null)
        : null;
    const formBusy =
        selectedAction?.phase === "busy" && selectedAction.kind !== "sync";

    const renderDetail = (
        source: DataSourceDisplayState,
        saved: DataSourceDisplayState,
    ) => {
        const displayName = getSourceProviderSettingsLabel(
            source.provider,
            language,
        );
        const status = getSourceStatus(saved, isZh);
        const displayed = getDisplayedStatus(status, selectedAction, isZh);
        const actionMessage = getSourceActionMessage(selectedAction, isZh);
        const interactionDisabled = status.state === "planned" || formBusy;
        const fields = getProviderFormFields(
            source,
            secretDrafts,
            language,
            "settings",
        );
        const titleWritebackField = fields.find(
            (field) => field.key === "syncTitleToSource",
        );
        const advancedFields = fields.filter(
            (field) => field.id === "source-org-id",
        );
        const primaryFields = fields.filter(
            (field) =>
                field !== titleWritebackField &&
                !advancedFields.includes(field),
        );
        const serviceAddress = providerUsesCustomServerSelector(source.provider)
            ? null
            : getProviderServiceAddressDisplay(source, language);
        const [reconnectTitle, reconnectDescription, reconnectLabel] =
            getReconnectCopy(status, isZh);
        const isAction = (
            kind: SourceAction["kind"],
            phase: SourceAction["phase"],
        ) => selectedAction?.kind === kind && selectedAction.phase === phase;
        const hasMissingFields =
            getMissingSourceFields(source, fields).length > 0;
        const setEnabled = (enabled: boolean) =>
            updateSource(source.provider, (current) => ({
                ...current,
                enabled,
            }));

        const testSource = () => {
            if (hasMissingFields) rejectAction(source.provider, "test");
            else void testSourceSettings(source);
        };
        const reconnectSource = () => {
            if (hasMissingFields) rejectAction(source.provider, "reconnect");
            else void reconnectSourceSettings(source);
        };
        const focusSignInField = () => {
            const field = fields.find(
                (candidate) =>
                    candidate.target === "secret" && !candidate.readOnly,
            );
            if (field) {
                document
                    .getElementById(`${source.provider}-${field.id}`)
                    ?.focus();
            }
        };
        const renderField = (field: DataSourceFormField) => (
            <DataSourceFieldControl
                disabled={interactionDisabled}
                field={field}
                fieldId={`${source.provider}-${field.id}`}
                key={field.id}
                onValueChange={(nextField, value) =>
                    updateField(source, nextField, value)
                }
                variant="sourceProviderDetail"
            />
        );

        const canRetrySync =
            ["error", "permission"].includes(status.state) ||
            isAction("sync", "error");
        const bannerAction = canRetrySync ? (
            <SettingsActionButton
                variant="default"
                onClick={() => void syncSource(source)}
            >
                {isZh ? "重试同步" : "Retry sync"}
            </SettingsActionButton>
        ) : status.state === "expired" && !actionMessage ? (
            <SettingsActionButton variant="default" onClick={focusSignInField}>
                {isZh ? "填写登录信息" : "Update sign-in"}
            </SettingsActionButton>
        ) : null;
        const enabledId = `${source.provider}-enabled`;
        const automaticUpdatesId = `${source.provider}-automatic-updates`;
        const titleWritebackId = titleWritebackField
            ? `${source.provider}-${titleWritebackField.id}`
            : undefined;

        return (
            <>
                <header className="mb-[18px] flex items-start justify-between gap-4">
                    <div className="min-w-0">
                        <h3
                            id={providerDetailTitleId}
                            className="text-lg! leading-[25px]! font-semibold"
                        >
                            {displayName}
                        </h3>
                        <p className="mt-1 text-[12.5px]! leading-normal text-muted-foreground">
                            {[
                                getSourceAuthModeDisplayLabel(
                                    source.authMode,
                                    language,
                                ),
                                saved.connected && saved.recordingCount
                                    ? isZh
                                        ? `已导入 ${saved.recordingCount} 条录音`
                                        : `${saved.recordingCount} imported`
                                    : null,
                            ]
                                .filter(Boolean)
                                .join(" · ")}
                        </p>
                    </div>
                    <SourceStatusBadge
                        aria-live="polite"
                        busy={displayed.busy}
                        className="h-6 px-2.5 text-[11.5px]"
                        label={displayed.label}
                        providerName={displayName}
                        tone={displayed.tone}
                    />
                </header>

                {loadErrorAlert}

                {actionMessage ? (
                    <SourceBanner {...actionMessage} action={bannerAction} />
                ) : status.state !== "connected" &&
                  selectedAction?.phase !== "busy" ? (
                    <SourceBanner
                        {...status}
                        action={bannerAction}
                        tone={status.tone === "ok" ? "info" : status.tone}
                    />
                ) : isAction("sync", "busy") ? (
                    <SourceBanner
                        description={
                            isZh
                                ? "正在读取所有已启用来源的新录音，完成后会自动更新。"
                                : "Reading new recordings from every enabled source. This updates when it finishes."
                        }
                        title={
                            isZh ? "正在拉取最新录音" : "Fetching recordings"
                        }
                        tone="info"
                    />
                ) : null}

                {source.authModes.length > 1 ? (
                    <SourceAuthModePicker
                        disabled={interactionDisabled}
                        onChange={(authMode) =>
                            updateSource(source.provider, (current) => ({
                                ...current,
                                authMode,
                            }))
                        }
                        source={source}
                    />
                ) : null}

                <FieldGroup className="gap-0">
                    {serviceAddress
                        ? renderField({
                              description:
                                  serviceAddress.description ?? undefined,
                              id: "base-url",
                              key: "baseUrl",
                              kind: "text",
                              label: serviceAddress.label,
                              readOnly: serviceAddress.readOnly,
                              target: "root",
                              value: serviceAddress.value,
                          })
                        : null}
                    {primaryFields.map(renderField)}
                    {advancedFields.length > 0 ? (
                        <p className="pt-4 text-xs! font-semibold text-muted-foreground">
                            {isZh ? "高级选项（可选）" : "Advanced (optional)"}
                        </p>
                    ) : null}
                    {advancedFields.map(renderField)}
                </FieldGroup>

                <Separator className="my-3" />

                <FieldGroup className="gap-0">
                    <SettingsRow
                        controlId={automaticUpdatesId}
                        description={
                            syncSettings.autoSyncEnabled
                                ? formatSyncInterval(
                                      syncSettings.syncIntervalSeconds,
                                      isZh,
                                  )
                                : isZh
                                  ? "「杂项」里的自动同步已关闭，只能手动同步"
                                  : "Auto sync is off under Misc, so only manual syncs run"
                        }
                        label={isZh ? "自动更新" : "Automatic updates"}
                    >
                        <Switch
                            id={automaticUpdatesId}
                            aria-describedby={`${automaticUpdatesId}-description`}
                            checked={source.enabled}
                            disabled={interactionDisabled}
                            onCheckedChange={setEnabled}
                        />
                    </SettingsRow>
                    {titleWritebackField ? (
                        <SettingsRow
                            controlId={titleWritebackId}
                            description={
                                isZh
                                    ? `本机重命名录音后，把新标题写回 ${displayName}`
                                    : `After renaming locally, write the new title back to ${displayName}.`
                            }
                            label={
                                isZh
                                    ? "标题更新回来源"
                                    : "Title updates to source"
                            }
                        >
                            <Switch
                                id={titleWritebackId}
                                aria-describedby={`${titleWritebackId}-description`}
                                checked={Boolean(titleWritebackField.value)}
                                disabled={interactionDisabled}
                                onCheckedChange={(checked) =>
                                    updateField(
                                        source,
                                        titleWritebackField,
                                        checked,
                                    )
                                }
                            />
                        </SettingsRow>
                    ) : null}
                    <SettingsRow
                        controlId={enabledId}
                        description={
                            isZh
                                ? "关闭并保存后，不再从此来源读取任何新录音"
                                : "Turn off and save to stop reading new recordings from this source."
                        }
                        label={isZh ? "启用同步" : "Enable sync"}
                    >
                        <Switch
                            id={enabledId}
                            aria-describedby={`${enabledId}-description`}
                            checked={source.enabled}
                            disabled={interactionDisabled}
                            onCheckedChange={setEnabled}
                        />
                    </SettingsRow>
                </FieldGroup>

                <Separator className="my-3" />

                <SettingsActions
                    disabled={interactionDisabled}
                    errorLabel={isZh ? "保存失败" : "Save failed"}
                    label={isZh ? "测试与保存" : "Test and save"}
                    onSave={() => void saveSourceSettings(source)}
                    saveLabel={isZh ? "保存" : "Save"}
                    state={
                        selectedAction?.kind !== "save"
                            ? "idle"
                            : selectedAction.phase === "busy"
                              ? "saving"
                              : selectedAction.phase === "done"
                                ? "saved"
                                : "error"
                    }
                >
                    <SettingsActionButton
                        variant="outline"
                        aria-busy={isAction("test", "busy")}
                        disabled={interactionDisabled}
                        onClick={testSource}
                    >
                        {isAction("test", "busy")
                            ? isZh
                                ? "测试中"
                                : "Testing"
                            : isAction("test", "done")
                              ? isZh
                                  ? "连接正常"
                                  : "Ready"
                              : isZh
                                ? "测试连接"
                                : "Test"}
                        {isAction("test", "busy") ? (
                            <Spinner size="2xs" aria-hidden="true" />
                        ) : null}
                    </SettingsActionButton>
                </SettingsActions>

                <FieldGroup className="mt-3 gap-0">
                    <SettingsRow
                        description={reconnectDescription}
                        label={reconnectTitle}
                    >
                        <SettingsActionButton
                            variant={
                                ["needs-setup", "paused"].includes(status.state)
                                    ? "default"
                                    : "outline"
                            }
                            aria-busy={isAction("reconnect", "busy")}
                            disabled={interactionDisabled}
                            onClick={reconnectSource}
                        >
                            {isAction("reconnect", "busy")
                                ? isZh
                                    ? "连接中"
                                    : "Connecting"
                                : reconnectLabel}
                            {isAction("reconnect", "busy") ? (
                                <Spinner size="2xs" aria-hidden="true" />
                            ) : null}
                        </SettingsActionButton>
                    </SettingsRow>
                    {saved.enabled || hasSavedSecrets(saved) ? (
                        <SettingsRow
                            description={
                                isZh
                                    ? `删除已保存的 ${displayName} 登录信息；已导入的录音会保留`
                                    : `Delete the saved ${displayName} sign-in details. Imported recordings stay.`
                            }
                            label={isZh ? "断开连接" : "Disconnect"}
                        >
                            <SettingsActionButton
                                variant="outline"
                                className="text-destructive hover:text-destructive"
                                aria-busy={isAction("disconnect", "busy")}
                                disabled={interactionDisabled}
                                onClick={() =>
                                    void disconnectSourceSettings(source)
                                }
                            >
                                {isAction("disconnect", "busy")
                                    ? isZh
                                        ? "断开中"
                                        : "Disconnecting"
                                    : isZh
                                      ? "断开连接"
                                      : "Disconnect"}
                                {isAction("disconnect", "busy") ? (
                                    <Spinner size="2xs" aria-hidden="true" />
                                ) : null}
                            </SettingsActionButton>
                        </SettingsRow>
                    ) : null}
                </FieldGroup>

                {status.state === "connected-empty" ? (
                    <SourceNote
                        title={
                            isZh
                                ? "这个来源还没有录音"
                                : "No recordings from this source yet"
                        }
                        description={
                            isZh
                                ? "录制后会在下次同步时出现在录音列表里。"
                                : "New recordings show up in the library after the next sync."
                        }
                    />
                ) : status.state === "paused" ? (
                    <SourceNote
                        title={isZh ? "同步已暂停" : "Sync is paused"}
                        description={
                            isZh
                                ? "打开「启用同步」并保存，或点「重新启用」即可恢复。"
                                : "Turn on Enable sync and save, or choose Enable to resume."
                        }
                    />
                ) : null}
            </>
        );
    };

    return (
        <div
            ref={scrollRef}
            aria-busy={isLoading}
            className="grid min-h-0 grid-rows-[auto_minmax(0,1fr)] overflow-hidden p-0 sm:grid-cols-[220px_minmax(0,1fr)] sm:grid-rows-1 lg:grid-cols-[280px_minmax(0,1fr)]"
        >
            <div className="border-b border-border bg-secondary/30 px-4 py-3 sm:hidden">
                <Select
                    id="data-source-provider-select"
                    aria-label={isZh ? "选择数据源" : "Select a data source"}
                    options={orderedSources.map((source) => ({
                        label: getSourceProviderSettingsLabel(
                            source.provider,
                            language,
                        ),
                        value: source.provider,
                    }))}
                    placeholder={isZh ? "选择数据源" : "Select a data source"}
                    value={selectedSource?.provider ?? ""}
                    onValueChange={(value) => {
                        if (isSourceProvider(value)) setSelectedProvider(value);
                    }}
                />
            </div>
            <aside
                className="hidden min-h-0 flex-col gap-1.5 overflow-y-auto border-r border-border bg-secondary/30 px-3.5 py-4 sm:flex"
                aria-label={isZh ? "数据源列表" : "Data source list"}
            >
                <h2 className="px-2 pt-1 pb-2 font-mono text-[11px]! font-semibold tracking-[.08em]! text-muted-foreground! uppercase">
                    {isZh ? "来源" : "Data Sources"} ·{" "}
                    {orderedSavedSources.length || "…"}
                </h2>

                {orderedSavedSources.map((source) => (
                    <DataSourceProviderTile
                        action={actions[source.provider] ?? null}
                        isSelected={
                            source.provider === selectedSource?.provider
                        }
                        key={source.provider}
                        onSelect={() => setSelectedProvider(source.provider)}
                        source={source}
                    />
                ))}
            </aside>

            <section
                ref={providerDetailRef}
                id={SOURCE_PROVIDER_DETAIL_ID}
                aria-labelledby={providerDetailTitleId}
                data-panel="source-provider-detail"
                className="min-h-0 overflow-y-auto px-4 py-4 [overscroll-behavior:contain] sm:px-5 sm:py-[22px] lg:px-[26px]"
                aria-busy={formBusy}
            >
                {selectedSource && savedSource ? (
                    renderDetail(selectedSource, savedSource)
                ) : loadErrorAlert ? (
                    loadErrorAlert
                ) : (
                    <Empty className="mt-4 flex-none">
                        <EmptyHeader>
                            <EmptyTitle>
                                {isZh ? "正在读取来源" : "Loading sources"}
                            </EmptyTitle>
                            <EmptyDescription aria-live="polite">
                                {isZh
                                    ? "请稍候，正在读取已保存的数据源状态。"
                                    : "Reading saved data source status."}
                            </EmptyDescription>
                        </EmptyHeader>
                    </Empty>
                )}
            </section>
        </div>
    );
}
