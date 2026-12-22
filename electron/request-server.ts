import {
    createServer,
    type IncomingMessage,
    type Server,
    type ServerResponse,
} from "node:http";
import {
    CREDENTIAL_HEADER,
    isAllowedRequest,
    toRequestPath,
} from "./access-gate";

export type RequestHandler = (
    request: IncomingMessage,
    response: ServerResponse,
) => Promise<unknown>;

function reply(response: ServerResponse, status: number) {
    response.writeHead(status, { connection: "close" }).end();
}

/**
 * The local HTTP server in front of Next. Every request, static files
 * included, passes the access gate before Next sees it.
 */
export function createRequestServer(credential: string) {
    const active = new Set<Promise<unknown>>();
    let handler: RequestHandler | null = null;
    let stopping = false;

    const server: Server = createServer((request, response) => {
        const requestPath = toRequestPath(request.url);
        if (
            requestPath === null ||
            !isAllowedRequest(request.headers, credential)
        ) {
            reply(response, 403);
            return;
        }
        // There is no sign-in here, and these routes could create other users.
        if (/^\/api\/auth(?:[/?]|$)/i.test(requestPath)) {
            reply(response, 404);
            return;
        }
        if (!handler || stopping) {
            reply(response, 503);
            return;
        }

        request.url = requestPath;
        delete request.headers[CREDENTIAL_HEADER];
        const run = handler(request, response).catch((error) => {
            console.error("[server] request failed:", error);
            response.destroy();
        });
        active.add(run);
        void run.finally(() => active.delete(run));
    });
    server.on("upgrade", (_request, socket) => socket.destroy());

    return {
        server,
        setHandler(next: RequestHandler) {
            handler = next;
        },
        listen() {
            return new Promise<number>((resolve, reject) => {
                server.once("error", reject);
                server.listen(0, "127.0.0.1", () => {
                    const address = server.address();
                    if (address && typeof address === "object") {
                        resolve(address.port);
                    } else {
                        reject(new Error("The server has no port"));
                    }
                });
            });
        },
        /** Refuses new requests and lets the current ones finish. */
        async drain(timeoutMs: number) {
            stopping = true;
            server.close();
            await Promise.race([
                Promise.allSettled([...active]),
                new Promise((resolve) => setTimeout(resolve, timeoutMs)),
            ]);
            server.closeAllConnections();
        },
    };
}
