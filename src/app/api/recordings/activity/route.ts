import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import type { TranscriptionActivityResponse } from "@/lib/transcription/job-state";
import { listTranscriptionActivityForUser } from "@/server/modules/recordings";

const NO_STORE = { "Cache-Control": "private, no-store" };

/** Read only: the transcription runs behind the notices, over all recordings. */
export async function GET(request: Request) {
    try {
        const session = await auth.api.getSession({
            headers: request.headers,
        });

        if (!session?.user) {
            return NextResponse.json(
                { error: "Unauthorized" },
                { status: 401, headers: NO_STORE },
            );
        }

        const since = new URL(request.url).searchParams.get("completedSince");
        const completedSince = since === null ? null : new Date(since);
        if (completedSince && Number.isNaN(completedSince.getTime())) {
            return NextResponse.json(
                { error: "Invalid completedSince" },
                { status: 400, headers: NO_STORE },
            );
        }

        // Taken before the read, so nothing that finishes during it is missed.
        const checkedAt = new Date().toISOString();
        const entries = await listTranscriptionActivityForUser(
            session.user.id,
            { completedSince },
        );

        return NextResponse.json(
            { checkedAt, entries } satisfies TranscriptionActivityResponse,
            { headers: NO_STORE },
        );
    } catch (error) {
        console.error("Error fetching transcription activity:", error);
        return NextResponse.json(
            { error: "Failed to fetch transcription activity" },
            { status: 500, headers: NO_STORE },
        );
    }
}
