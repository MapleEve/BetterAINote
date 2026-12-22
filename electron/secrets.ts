import { randomBytes } from "node:crypto";
import {
    closeSync,
    fsyncSync,
    mkdirSync,
    openSync,
    readFileSync,
    renameSync,
    writeSync,
} from "node:fs";
import path from "node:path";

export interface AppSecrets {
    authSecret: string;
    encryptionKey: string;
}

/** The part of Electron's safeStorage that is used here. */
export interface SecretCipher {
    isEncryptionAvailable(): boolean;
    encryptString(value: string): Buffer;
    decryptString(value: Buffer): string;
}

export type SecretsErrorCode = "unavailable" | "missing" | "unreadable";

export class SecretsError extends Error {
    constructor(readonly code: SecretsErrorCode) {
        super(`App secrets error: ${code}`);
        this.name = "SecretsError";
    }
}

const HEX_KEY = /^[0-9a-f]{64}$/;

function readStoredFile(file: string) {
    try {
        return readFileSync(file, "utf8");
    } catch (error) {
        if ((error as NodeJS.ErrnoException).code === "ENOENT") {
            return null;
        }
        throw new SecretsError("unreadable");
    }
}

function decryptStored(stored: string, cipher: SecretCipher): AppSecrets {
    try {
        const { data } = JSON.parse(stored) as { data: string };
        const secrets = JSON.parse(
            cipher.decryptString(Buffer.from(data, "base64")),
        ) as AppSecrets;
        if (
            HEX_KEY.test(secrets.authSecret) &&
            HEX_KEY.test(secrets.encryptionKey)
        ) {
            return {
                authSecret: secrets.authSecret,
                encryptionKey: secrets.encryptionKey,
            };
        }
    } catch {
        // Reported below without the cause, which could contain key material.
    }
    throw new SecretsError("unreadable");
}

function writeDurably(file: string, contents: string) {
    mkdirSync(path.dirname(file), { recursive: true });
    const temporary = `${file}.${process.pid}.tmp`;
    const descriptor = openSync(temporary, "w", 0o600);
    try {
        writeSync(descriptor, contents);
        fsyncSync(descriptor);
    } finally {
        closeSync(descriptor);
    }
    renameSync(temporary, file);
}

/**
 * Loads the keys, creating them only for an empty data directory. Saved source
 * credentials can only be decrypted with the original key, so any other
 * problem is reported and nothing is written.
 */
export function loadOrCreateSecrets(params: {
    file: string;
    cipher: SecretCipher;
    hasExistingData: boolean;
}): AppSecrets {
    const { file, cipher } = params;
    const stored = readStoredFile(file);

    if (stored === null && params.hasExistingData) {
        throw new SecretsError("missing");
    }
    if (!cipher.isEncryptionAvailable()) {
        throw new SecretsError("unavailable");
    }
    if (stored !== null) {
        return decryptStored(stored, cipher);
    }

    const secrets: AppSecrets = {
        authSecret: randomBytes(32).toString("hex"),
        encryptionKey: randomBytes(32).toString("hex"),
    };
    const data = cipher
        .encryptString(JSON.stringify(secrets))
        .toString("base64");
    writeDurably(file, `${JSON.stringify({ version: 1, data })}\n`);
    return secrets;
}
