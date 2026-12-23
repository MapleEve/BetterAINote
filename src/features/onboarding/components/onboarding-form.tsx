"use client";

import {
    AlertCircle,
    ArrowLeft,
    Check,
    CircleCheck,
    Database,
    FileText,
    type LucideIcon,
    Rocket,
    UserRound,
} from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { SettingsButton } from "@/components/business/settings-actions";
import {
    SettingsFrame,
    SettingsWindow,
} from "@/components/business/settings-frame";
import {
    SettingsPane,
    SettingsPaneSkeleton,
} from "@/components/business/settings-pane";
import {
    SettingsRail,
    SettingsRailGroup,
    SettingsRailItem,
} from "@/components/business/settings-rail";
import { useLanguage } from "@/components/language-provider";
import { Banner } from "@/components/ui/banner";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/select";
import {
    getStepIndex,
    ONBOARDING_STEPS,
    type OnboardingStepId,
    useOnboarding,
} from "@/features/onboarding/use-onboarding";
import { FinishStep } from "./finish-step";
import { SourceStep } from "./source-step";
import { SpeakersStep } from "./speakers-step";
import { TranscriptionStep } from "./transcription-step";

const STEP_ICONS: Record<OnboardingStepId, LucideIcon> = {
    finish: CircleCheck,
    source: Database,
    speakers: UserRound,
    transcription: FileText,
};

export function OnboardingForm({ onConnected }: { onConnected?: () => void }) {
    const { t } = useLanguage();
    const flow = useOnboarding(onConnected);
    const { activeStep, controlsLocked, source, stepTitle } = flow;
    const activeIndex = getStepIndex(activeStep);

    const notices: ReactNode = (
        <>
            {flow.restoreFailed ? (
                <Banner
                    actions={
                        <SettingsButton
                            onClick={() => void flow.restoreOnboarding()}
                            variant="primary"
                        >
                            {t("common.retry")}
                        </SettingsButton>
                    }
                    className="mb-4"
                    icon={<AlertCircle />}
                    role="alert"
                    title={t("onboarding.restoreFailed")}
                    tone="err"
                    variant="detail"
                />
            ) : null}
            {flow.finishError ? (
                <Banner
                    className="mb-4"
                    icon={<AlertCircle />}
                    id="onboarding-finish-error"
                    role="alert"
                    title={flow.finishError}
                    tone="err"
                    variant="detail"
                />
            ) : null}
        </>
    );
    const paneProps = {
        "aria-busy": controlsLocked,
        "aria-labelledby": "onboarding-step-title",
        description: t(`onboarding.steps.${activeStep}.hint`),
        title: stepTitle(activeStep),
        titleId: "onboarding-step-title",
        titleLevel: 2 as const,
    };

    return (
        <main
            ref={flow.stepPanelRef}
            aria-busy={controlsLocked}
            aria-labelledby="onboarding-title"
            className="grid h-[calc(100svh-var(--window-inset))] place-items-center px-8 pt-2 pb-8"
        >
            <SettingsWindow>
                <SettingsFrame
                    actions={
                        <Button asChild size="sm" variant="ghost">
                            <Link href="/dashboard">
                                <ArrowLeft aria-hidden="true" />
                                {t("appShell.backToWorkspace")}
                            </Link>
                        </Button>
                    }
                    badge={<Rocket />}
                    compactNavigation={
                        <Select
                            aria-label={t("onboarding.stepNav")}
                            disabled={controlsLocked}
                            onValueChange={(step) =>
                                flow.goToStep(step as OnboardingStepId)
                            }
                            options={ONBOARDING_STEPS.map((step) => ({
                                label: stepTitle(step),
                                value: step,
                            }))}
                            value={activeStep}
                        />
                    }
                    navigation={
                        <SettingsRail aria-label={t("onboarding.stepNav")}>
                            <SettingsRailGroup label={t("onboarding.stepNav")}>
                                {ONBOARDING_STEPS.map((step, index) => {
                                    const Icon =
                                        index < activeIndex
                                            ? Check
                                            : STEP_ICONS[step];
                                    return (
                                        <SettingsRailItem
                                            key={step}
                                            aria-label={stepTitle(step)}
                                            disabled={controlsLocked}
                                            icon={<Icon aria-hidden="true" />}
                                            kind="step"
                                            label={t(
                                                `onboarding.steps.${step}.title`,
                                            )}
                                            onClick={() => flow.goToStep(step)}
                                            selected={step === activeStep}
                                        />
                                    );
                                })}
                            </SettingsRailGroup>
                        </SettingsRail>
                    }
                    subtitle={t("onboarding.summary")}
                    title={t("onboarding.title")}
                    titleAs="h1"
                    titleId="onboarding-title"
                >
                    {flow.isRestoring ? (
                        <SettingsPaneSkeleton
                            label={t("onboarding.restoring")}
                        />
                    ) : activeStep === "source" ? (
                        <SourceStep
                            {...source}
                            isConnecting={source.isSaving}
                            isSaving={controlsLocked}
                            notices={notices}
                            onNext={() => void flow.connectSourceAndContinue()}
                            paneProps={paneProps}
                        />
                    ) : (
                        <SettingsPane {...paneProps}>
                            {notices}
                            {activeStep === "transcription" ? (
                                <TranscriptionStep
                                    connectedProviders={
                                        source.connectedProviders
                                    }
                                    defaultTranscriptionSource={
                                        flow.defaultTranscriptionSource
                                    }
                                    isSaving={controlsLocked}
                                    onBack={flow.goBack}
                                    onNext={() =>
                                        void flow.continueFromTranscription(
                                            false,
                                        )
                                    }
                                    onSkip={() =>
                                        void flow.continueFromTranscription(
                                            true,
                                        )
                                    }
                                    setDefaultTranscriptionSource={
                                        flow.setDefaultTranscriptionSource
                                    }
                                />
                            ) : activeStep === "speakers" ? (
                                <SpeakersStep
                                    isSaving={controlsLocked}
                                    onBack={flow.goBack}
                                    onNext={() =>
                                        void flow.continueFromSpeakers(false)
                                    }
                                    onSkip={() =>
                                        void flow.continueFromSpeakers(true)
                                    }
                                    setSpeakerName={flow.renameSpeaker}
                                    setSpeakerVoiceprint={
                                        flow.setSpeakerVoiceprint
                                    }
                                    speakerName={flow.speakerName}
                                    speakerState={flow.speakerState}
                                    speakerVoiceprint={flow.speakerVoiceprint}
                                />
                            ) : (
                                <FinishStep
                                    connectedSource={flow.connectedSource}
                                    defaultTranscriptionSource={
                                        flow.defaultTranscriptionSource
                                    }
                                    finishError={flow.finishError}
                                    isFinishing={flow.isFinishing}
                                    isSaving={controlsLocked}
                                    onBack={flow.goBack}
                                    onFinish={() => void flow.handleFinish()}
                                    pendingSources={source.unsavedProviders}
                                    speakerName={flow.speakerName}
                                    speakerState={flow.speakerState}
                                    transcriptionChanged={
                                        flow.transcriptionChanged
                                    }
                                />
                            )}
                        </SettingsPane>
                    )}
                </SettingsFrame>
            </SettingsWindow>
        </main>
    );
}
