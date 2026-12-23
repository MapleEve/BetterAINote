"use client";

import { AlertCircle, ArrowLeft } from "lucide-react";
import Link from "next/link";
import { SettingsButton } from "@/components/business/settings-actions";
import { SetupCard } from "@/components/business/setup-card";
import { useLanguage } from "@/components/language-provider";
import { Banner } from "@/components/ui/banner";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { StepProgress } from "@/components/ui/step-progress";
import {
    getStepIndex,
    ONBOARDING_STEPS,
    useOnboarding,
} from "@/features/onboarding/use-onboarding";
import { FinishStep } from "./finish-step";
import { SourceStep } from "./source-step";
import { SpeakersStep } from "./speakers-step";
import { TranscriptionStep } from "./transcription-step";

const TITLE_ID = "onboarding-step-title";

export function OnboardingForm({ onConnected }: { onConnected?: () => void }) {
    const { t } = useLanguage();
    const flow = useOnboarding(onConnected);
    const { activeStep, controlsLocked, source } = flow;

    return (
        // Only the part below the window title bar scrolls.
        <div className="relative h-[calc(100svh-var(--window-inset))]">
            <main
                ref={flow.stepPanelRef}
                aria-busy={controlsLocked}
                aria-labelledby={TITLE_ID}
                className="flex h-full flex-col items-center overflow-y-auto px-8 pt-[max(56px,12svh)] pb-8"
            >
                <SetupCard
                    description={t(`onboarding.steps.${activeStep}.hint`)}
                    descriptionId="onboarding-step-description"
                    progress={
                        <StepProgress
                            aria-label={t("onboarding.stepNav")}
                            current={getStepIndex(activeStep)}
                            disabled={controlsLocked}
                            onStepChange={(index) =>
                                flow.goToStep(ONBOARDING_STEPS[index])
                            }
                            steps={ONBOARDING_STEPS.map(flow.stepTitle)}
                        />
                    }
                    title={flow.stepTitle(activeStep)}
                    titleId={TITLE_ID}
                >
                    {flow.restoreFailed ? (
                        <Banner
                            actions={
                                <SettingsButton
                                    onClick={() =>
                                        void flow.restoreOnboarding()
                                    }
                                >
                                    {t("common.retry")}
                                </SettingsButton>
                            }
                            className="mb-3.5"
                            icon={<AlertCircle />}
                            role="alert"
                            title={t("onboarding.restoreFailed")}
                            tone="err"
                            variant="notice"
                        />
                    ) : null}
                    {flow.finishError ? (
                        <Banner
                            className="mb-3.5"
                            icon={<AlertCircle />}
                            id="onboarding-finish-error"
                            role="alert"
                            title={flow.finishError}
                            tone="err"
                            variant="notice"
                        />
                    ) : null}
                    {flow.isRestoring ? (
                        <div className="flex flex-col gap-1.5">
                            <output className="sr-only">
                                {t("onboarding.restoring")}
                            </output>
                            <Skeleton className="h-[41px]" />
                            <Skeleton className="h-[41px]" />
                            <Skeleton className="h-[41px]" />
                        </div>
                    ) : activeStep === "source" ? (
                        <SourceStep
                            {...source}
                            isConnecting={source.isSaving}
                            isSaving={controlsLocked}
                            onNext={() => void flow.connectSourceAndContinue()}
                        />
                    ) : activeStep === "transcription" ? (
                        <TranscriptionStep
                            connectedProviders={source.connectedProviders}
                            defaultTranscriptionSource={
                                flow.defaultTranscriptionSource
                            }
                            isSaving={controlsLocked}
                            onBack={flow.goBack}
                            onNext={() =>
                                void flow.continueFromTranscription(false)
                            }
                            onSkip={() =>
                                void flow.continueFromTranscription(true)
                            }
                            setDefaultTranscriptionSource={
                                flow.setDefaultTranscriptionSource
                            }
                        />
                    ) : activeStep === "speakers" ? (
                        <SpeakersStep
                            isSaving={controlsLocked}
                            onBack={flow.goBack}
                            onNext={() => void flow.continueFromSpeakers(false)}
                            onSkip={() => void flow.continueFromSpeakers(true)}
                            setSpeakerName={flow.renameSpeaker}
                            setSpeakerVoiceprint={flow.setSpeakerVoiceprint}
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
                            transcriptionChanged={flow.transcriptionChanged}
                        />
                    )}
                </SetupCard>
            </main>
            <Button
                asChild
                className="absolute top-3 right-4"
                size="sm"
                variant="ghost"
            >
                <Link href="/dashboard">
                    <ArrowLeft aria-hidden="true" />
                    {t("appShell.backToWorkspace")}
                </Link>
            </Button>
        </div>
    );
}
