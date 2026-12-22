import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { summarizeSourceError } from "@/lib/data-sources/error-log";
import { AppError, createErrorResponse, ErrorCode } from "@/lib/errors";
import {
    getDataSourceSyncStatusForUser,
    runManualDataSourceSyncForUser,
    waitForDataSourcesCoreReady,
} from "@/server/modules/data-sources";
import { createDataSourceSyncPublicErrorResponse } from "@/server/modules/data-sources/data-source-sync-public-errors";

function createSyncErrorResponse(error: unknown) {
    if (error instanceof AppError) {
        return createErrorResponse(error, ErrorCode.DATA_SOURCE_SYNC_ERROR);
    }

    return createDataSourceSyncPublicErrorResponse(error);
}

export async function GET(request: Request) {
    try {
        await waitForDataSourcesCoreReady();
        const session = await auth.api.getSession({
            headers: request.headers,
        });

        if (!session?.user) {
            const error = new AppError(
                ErrorCode.UNAUTHORIZED,
                "You must be logged in to view sync status",
                401,
            );
            const response = createErrorResponse(error);
            return NextResponse.json(response.body, {
                status: response.status,
            });
        }

        return NextResponse.json(
            await getDataSourceSyncStatusForUser(session.user.id),
        );
    } catch (error) {
        console.error(
            "Error fetching data source sync status:",
            summarizeSourceError(error),
        );
        const response = createSyncErrorResponse(error);
        return NextResponse.json(response.body, { status: response.status });
    }
}

export async function POST(request: Request) {
    try {
        await waitForDataSourcesCoreReady();
        const session = await auth.api.getSession({
            headers: request.headers,
        });

        if (!session?.user) {
            const error = new AppError(
                ErrorCode.UNAUTHORIZED,
                "You must be logged in to sync recordings",
                401,
            );
            const response = createErrorResponse(error);
            return NextResponse.json(response.body, {
                status: response.status,
            });
        }

        return NextResponse.json(
            await runManualDataSourceSyncForUser(session.user.id),
        );
    } catch (error) {
        console.error(
            "Error syncing data sources:",
            summarizeSourceError(error),
        );
        const response = createSyncErrorResponse(error);
        return NextResponse.json(response.body, { status: response.status });
    }
}
