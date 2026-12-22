import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import {
    getRecordingSourceReport,
    RecordingSourceReportError,
} from "@/server/modules/recordings";
import {
    getSourceRepullFailureHttpStatus,
    getSourceRepullStatus,
    repullRecordingSource,
} from "@/server/modules/sync/source-repull";

function noStoreJson(body: unknown, init?: ResponseInit) {
    return NextResponse.json(body, {
        ...init,
        headers: {
            "Cache-Control": "private, no-store",
            ...(init?.headers ?? {}),
        },
    });
}

export async function GET(
    request: Request,
    { params }: { params: Promise<{ id: string }> },
) {
    try {
        const session = await auth.api.getSession({
            headers: request.headers,
        });

        if (!session?.user) {
            return noStoreJson({ error: "Unauthorized" }, { status: 401 });
        }

        const { id } = await params;
        const report = await getRecordingSourceReport(session.user.id, id);
        return noStoreJson({
            ...report,
            repull: getSourceRepullStatus(
                session.user.id,
                id,
                report.sourceUpdatedAt,
            ),
        });
    } catch (error) {
        if (error instanceof RecordingSourceReportError) {
            return noStoreJson(
                { error: error.message },
                { status: error.status },
            );
        }

        console.error("Error loading source report:", error);
        return noStoreJson(
            { error: "Failed to load source report" },
            { status: 500 },
        );
    }
}

export async function POST(
    request: Request,
    { params }: { params: Promise<{ id: string }> },
) {
    try {
        const session = await auth.api.getSession({
            headers: request.headers,
        });

        if (!session?.user) {
            return noStoreJson({ error: "Unauthorized" }, { status: 401 });
        }

        const { id } = await params;
        const repull = await repullRecordingSource(session.user.id, id);

        if (repull.state === "failed" && repull.reason) {
            return noStoreJson(
                { error: "Failed to repull source", repull },
                { status: getSourceRepullFailureHttpStatus(repull.reason) },
            );
        }

        const report = await getRecordingSourceReport(session.user.id, id);
        return noStoreJson({ ...report, repull });
    } catch (error) {
        if (error instanceof RecordingSourceReportError) {
            return noStoreJson(
                { error: error.message },
                { status: error.status },
            );
        }

        console.error("Error repulling source report:", error);
        return noStoreJson(
            { error: "Failed to repull source" },
            { status: 500 },
        );
    }
}
