import { describe, expect, it } from "vitest";
import {
    isConnectionNeverEstablished,
    isHostUnreachable,
} from "@/lib/platform/network-errors";

function fetchError(cause: Record<string, unknown>) {
    return new TypeError("fetch failed", { cause });
}

describe("network errors", () => {
    it("treats a failed connection attempt as never sent", () => {
        for (const cause of [
            { code: "ECONNREFUSED" },
            { code: "ENOTFOUND" },
            { code: "EHOSTUNREACH", syscall: "connect" },
            {
                code: "EHOSTUNREACH",
                errors: [{ syscall: "connect" }, { syscall: "connect" }],
            },
        ]) {
            expect(isConnectionNeverEstablished(fetchError(cause))).toBe(true);
        }
    });

    it("keeps the outcome unknown once a connection was open", () => {
        for (const cause of [
            { code: "ECONNRESET", syscall: "read" },
            { code: "EHOSTUNREACH", syscall: "read" },
            {
                code: "EHOSTUNREACH",
                errors: [{ syscall: "connect" }, { syscall: "read" }],
            },
        ]) {
            expect(isConnectionNeverEstablished(fetchError(cause))).toBe(false);
        }
        expect(isConnectionNeverEstablished(null)).toBe(false);
        expect(isConnectionNeverEstablished(new Error("timeout"))).toBe(false);
    });

    it("does not call a refused connection unreachable", () => {
        expect(isHostUnreachable(fetchError({ code: "ECONNREFUSED" }))).toBe(
            false,
        );
    });
});
