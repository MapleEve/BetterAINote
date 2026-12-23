"use client";

import type { ComponentProps } from "react";
import { SettingsPaneSkeleton } from "@/components/business/settings-pane";
import { useLanguage } from "@/components/language-provider";

export function SettingsSectionSkeleton({
    scrollRef,
    ...props
}: Omit<ComponentProps<typeof SettingsPaneSkeleton>, "label" | "ref"> & {
    scrollRef?: ComponentProps<typeof SettingsPaneSkeleton>["ref"];
}) {
    const { t } = useLanguage();

    return (
        <SettingsPaneSkeleton
            ref={scrollRef}
            label={t("settingsDialog.loading")}
            {...props}
        />
    );
}
