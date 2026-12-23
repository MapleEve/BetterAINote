// Mounts the whole dashboard on one recording that is being transcribed, so the
// real status polling drives the banner.
import { createRoot } from "react-dom/client";
import { LanguageProvider } from "@/components/language-provider";
import { ConfirmDialogProvider } from "@/components/ui/confirm-dialog";
import { Workstation } from "@/features/dashboard/workstation";
import type { Recording } from "@/types/recording";

const recording: Recording = {
    audioUrl: "/api/recordings/A/audio",
    duration: 60_000,
    filename: "周会",
    filesize: 1,
    hasAudio: true,
    id: "A",
    providerDeviceId: "device",
    sourceProvider: "plaud",
    sourceRecordingId: "A",
    startTime: "2026-05-01T08:00:00.000Z",
    tags: [],
    upstreamDeleted: false,
};
const transcribed = document.body.dataset.transcribed === "true";

createRoot(document.getElementById("root") as HTMLElement).render(
    <LanguageProvider language="zh-CN">
        <ConfirmDialogProvider>
            <Workstation
                recordings={[recording]}
                transcriptionJobs={
                    new Map([
                        [
                            "A",
                            {
                                remoteStatus: "transcribing",
                                requestedAt: "2026-05-01T09:00:00.000Z",
                                status: "processing",
                            },
                        ],
                    ])
                }
                transcriptions={
                    new Map(
                        transcribed
                            ? [["A", { hasTranscript: true, text: "旧的内容" }]]
                            : [],
                    )
                }
            />
        </ConfirmDialogProvider>
    </LanguageProvider>,
);
