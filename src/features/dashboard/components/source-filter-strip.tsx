"use client";

import {
    FilterStack,
    type FilterStackNotice,
} from "@/components/business/filter-stack";
import { useLanguage } from "@/components/language-provider";
import {
    type DashboardSourceFilter,
    providerLabel,
    type SourceRowModel,
    type sourceFilterStackState,
    sourceNeedsSettings,
} from "@/features/dashboard/source-filter-state";

export type SourceFilterStripProps = {
    source: Exclude<DashboardSourceFilter, "all">;
    /** The favorite the source narrows. */
    from: string;
    state: ReturnType<typeof sourceFilterStackState>;
    message: string;
    selectedRow: SourceRowModel | null;
    total: number;
    visible: number;
    onClear: () => void;
    onRetrySync: () => void;
    onWiden: () => void;
    onOpenSettings: (key: SourceRowModel["key"]) => void;
};

/** The strip above the list that names the source and what it needs. */
export function SourceFilterStrip({
    source,
    from,
    state,
    message,
    selectedRow,
    total,
    visible,
    onClear,
    onRetrySync,
    onWiden,
    onOpenSettings,
}: SourceFilterStripProps) {
    const { language, t } = useLanguage();
    const notice: FilterStackNotice | null = !message
        ? null
        : state === "sync-error"
          ? {
                actionLabel: t("sourceFilterStack.retrySync"),
                control: "source-filter-retry-sync",
                kind: "sync-error",
                message,
                onAction: onRetrySync,
            }
          : state === "no-results"
            ? {
                  actionLabel: t("sourceFilterStack.widenFilter"),
                  control: "source-filter-widen",
                  kind: "no-results",
                  message,
                  onAction: onWiden,
              }
            : {
                  ...(selectedRow && sourceNeedsSettings(selectedRow.status)
                      ? {
                            actionLabel: t("sourceFilterStack.openSettings"),
                            control: "source-filter-open-settings",
                            onAction: () => onOpenSettings(selectedRow.key),
                        }
                      : {}),
                  kind: state === "expired" ? "expired" : "needs-setup",
                  message,
              };
    return (
        <FilterStack
            className="-mx-3 mt-2"
            clearLabel={t("sourceFilterStack.clearSourceFilter")}
            data-panel="dashboard-source-filter-stack"
            data-provider={source}
            data-state={state}
            filterLabel={t("sourceFilterStack.filter")}
            from={from}
            notice={notice}
            onClear={onClear}
            shown={{
                label: t("sourceFilterStack.showing"),
                total,
                visible,
            }}
            value={{
                label: providerLabel(source, language),
                provider: source,
            }}
        />
    );
}
