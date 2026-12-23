import { type ReactNode, startTransition, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { LanguageProvider } from "@/components/language-provider";
import { useReplacedTranscript } from "@/features/dashboard/retranscription-runs";
import { useDashboardDataSources } from "@/features/dashboard/use-dashboard-data-sources";
import { AiRenamePreview } from "@/features/recordings/components/ai-rename-preview";
import { RecordingTagManager } from "@/features/recordings/components/recording-tag-manager";
import type { RecordingTag } from "@/lib/recording-tags";
import type { Recording } from "@/types/recording";

/** What the test drives and reads from outside the page. */
type Bridge = {
    applying?: (value: boolean) => void;
    /** Turns the preview into one that is still being made. */
    loading?: () => void;
    /** Ends a save the way the workbench does. */
    saved?: () => void;
    finishSync?: (value: number | null | undefined) => void;
    /** Opens another recording the way the workbench does. */
    select?: (id: string) => void;
    /** Gives the finished run while a less urgent update is still waiting. */
    finishRun?: () => void;
    renders?: () => number;
    startRun?: () => void;
    tagsOf?: (id: string) => string[];
};
const bridge: Bridge = {};
Object.assign(window, { bridge });

const tag = (id: string): RecordingTag => ({
    color: "blue",
    icon: "tag",
    id,
    name: id,
    recordingCount: 1,
});

function Tags() {
    const [recordings, setRecordings] = useState<
        Record<string, RecordingTag[]>
    >({ A: [tag("a1"), tag("a2")], B: [tag("b1")] });
    const [catalog, setCatalog] = useState([tag("a1"), tag("a2"), tag("b1")]);
    const [selected, setSelected] = useState("A");
    const [open, setOpen] = useState(false);
    bridge.select = (id) =>
        flushSync(() => {
            setSelected(id);
            setOpen(false);
        });
    bridge.tagsOf = (id) => recordings[id].map((item) => item.name);
    return (
        <>
            <button
                data-control="recording-tag-manager"
                onClick={() => setOpen((value) => !value)}
                type="button"
            >
                tags
            </button>
            <RecordingTagManager
                availableTags={catalog}
                onAvailableTagsChange={setCatalog}
                onClose={() => setOpen(false)}
                onRecordingTagsChange={(id, tags) =>
                    setRecordings((current) => ({ ...current, [id]: tags }))
                }
                open={open}
                recording={
                    {
                        id: selected,
                        tags: recordings[selected],
                    } as unknown as Recording
                }
            />
            <input data-testid="elsewhere" />
        </>
    );
}

function Title() {
    const [open, setOpen] = useState(false);
    const [applying, setApplying] = useState(false);
    const [loading, setLoading] = useState(false);
    const buttonRef = useRef<HTMLButtonElement>(null);
    bridge.loading = () => flushSync(() => setLoading(true));
    bridge.saved = () =>
        flushSync(() => {
            setOpen(false);
            setApplying(false);
        });
    bridge.applying = (value) => flushSync(() => setApplying(value));
    return (
        <>
            <div style={{ display: "inline-flex", position: "relative" }}>
                <button
                    data-control="ai-rename"
                    onClick={() => setOpen(true)}
                    ref={buttonRef}
                    type="button"
                >
                    title
                </button>
                <AiRenamePreview
                    applying={applying}
                    onApply={() => {}}
                    onClose={(restoreFocus) => {
                        setOpen(false);
                        // As on the recording page: one frame later.
                        if (!restoreFocus) return;
                        requestAnimationFrame(() => buttonRef.current?.focus());
                    }}
                    onRegenerate={() => {}}
                    open={open}
                    originalTitle="old"
                    state={loading ? "loading" : "preview"}
                    suggestion="new"
                />
            </div>
            <input data-testid="elsewhere" style={{ marginTop: 400 }} />
        </>
    );
}

function Sources() {
    const [finishedAt, setFinishedAt] = useState<number | null>();
    const { dataSources, load, loadFailed } =
        useDashboardDataSources(finishedAt);
    bridge.finishSync = (value) => flushSync(() => setFinishedAt(value));
    return (
        <>
            <output data-testid="sources">
                {dataSources.map((source) => source.provider).join()}
            </output>
            <output data-testid="failed">{String(loadFailed)}</output>
            <button onClick={() => void load()} type="button">
                reload
            </button>
        </>
    );
}

const isRunning = (job: { status: string }) => job.status === "processing";

function Runs() {
    const [jobs, setJobs] = useState(
        new Map<string, { requestedAt: string; status: string }>(),
    );
    const [transcripts, setTranscripts] = useState(
        new Map<string, { hasTranscript?: boolean }>(),
    );
    const replaces = useReplacedTranscript(jobs, transcripts, isRunning);
    const rendersRef = useRef(0);
    rendersRef.current += 1;
    bridge.renders = () => rendersRef.current;
    const set = (status: string) => {
        // The page refreshes its data in a transition while status answers
        // arrive: until it is through, every render makes a new map.
        startTransition(async () => {
            setJobs((current) => new Map(current));
            await new Promise((resolve) => setTimeout(resolve, 300));
        });
        setJobs((current) =>
            new Map(current).set("A", { requestedAt: "t1", status }),
        );
    };
    bridge.startRun = () => set("processing");
    bridge.finishRun = () => {
        setTranscripts(new Map([["A", { hasTranscript: true }]]));
        set("succeeded");
    };
    const job = jobs.get("A");
    return (
        <output data-testid="run">
            {job ? `${job.status} ${replaces("A", job)}` : "none"}
        </output>
    );
}

const SCENES: Record<string, ReactNode> = {
    runs: <Runs />,
    sources: <Sources />,
    tags: <Tags />,
    title: <Title />,
};

const root = document.getElementById("root");
if (root) {
    createRoot(root).render(
        <LanguageProvider language="en">
            {SCENES[document.body.dataset.scene ?? ""]}
        </LanguageProvider>,
    );
}
