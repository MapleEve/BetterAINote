"use client";

import type { Ref } from "react";
import type { SettingsSection } from "@/types/settings";
import { DataSourcesSection } from "./sections/data-sources-section";
import { DisplaySection } from "./sections/display-section";
import { MiscSection } from "./sections/misc-section";
import { TitleGenerationSection } from "./sections/title-generation-section";
import { TranscriptionSection } from "./sections/transcription-section";
import { VoScriptSection } from "./sections/voscript-section";

interface SettingsContentProps {
    activeSection: SettingsSection;
    scrollRef?: Ref<HTMLDivElement>;
}

export function SettingsContent({
    activeSection,
    scrollRef,
}: SettingsContentProps) {
    switch (activeSection) {
        case "transcription":
            return <TranscriptionSection scrollRef={scrollRef} />;
        case "title-generation":
            return <TitleGenerationSection scrollRef={scrollRef} />;
        case "voscript":
            return <VoScriptSection scrollRef={scrollRef} />;
        case "data-sources":
            return <DataSourcesSection scrollRef={scrollRef} />;
        case "appearance":
            return <DisplaySection scrollRef={scrollRef} />;
        case "misc":
            return <MiscSection scrollRef={scrollRef} />;
        default:
            return null;
    }
}
