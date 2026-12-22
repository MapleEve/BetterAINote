import { constants, type Stats } from "node:fs";
import {
    access,
    lstat,
    mkdir,
    readFile,
    realpath,
    unlink,
    writeFile,
} from "node:fs/promises";
import { dirname, isAbsolute, join, relative, resolve } from "node:path";
import { env } from "../env";
import { StoragePathError, type StorageProvider } from "./types";

function isMissingFileError(error: unknown) {
    return (error as NodeJS.ErrnoException | null)?.code === "ENOENT";
}

/**
 * Local filesystem storage provider
 * Stores files in configured local storage path
 */
export class LocalStorage implements StorageProvider {
    private baseDir: string;

    constructor(baseDir?: string) {
        this.baseDir = resolve(baseDir || env.LOCAL_STORAGE_PATH);
    }

    /**
     * Ensure base directory exists
     */
    private async ensureBaseDir(): Promise<void> {
        try {
            await access(this.baseDir);
        } catch {
            await mkdir(this.baseDir, { recursive: true });
        }
    }

    /**
     * Validate that the key doesn't contain path traversal attacks
     * and get the safe full file path
     */
    private getFilePath(key: string): string {
        const normalizedKey = key.replace(/\\/g, "/");

        if (
            normalizedKey.includes("..") ||
            normalizedKey.startsWith("/") ||
            normalizedKey.includes("\0")
        ) {
            throw new Error("Invalid file key: path traversal detected");
        }

        const fullPath = join(this.baseDir, normalizedKey);
        const resolvedPath = resolve(fullPath);

        const relativePath = relative(this.baseDir, resolvedPath);
        if (
            relativePath.startsWith("..") ||
            resolve(relativePath) === resolvedPath
        ) {
            throw new Error("Invalid file key: path outside storage directory");
        }

        return resolvedPath;
    }

    async uploadFile(
        key: string,
        buffer: Buffer,
        contentType: string,
    ): Promise<string> {
        try {
            await this.ensureBaseDir();
            const filePath = this.getFilePath(key);

            const fileDir = dirname(filePath);
            try {
                await access(fileDir);
            } catch {
                await mkdir(fileDir, { recursive: true });
            }

            void contentType;
            await writeFile(filePath, buffer);
            return key;
        } catch (error) {
            throw new Error(
                `Failed to upload file to local storage: ${error instanceof Error ? error.message : String(error)}`,
            );
        }
    }

    async downloadFile(key: string): Promise<Buffer> {
        try {
            const filePath = this.getFilePath(key);
            return await readFile(filePath);
        } catch (error) {
            throw new Error(
                `Failed to download file from local storage: ${error instanceof Error ? error.message : String(error)}`,
            );
        }
    }

    async getSignedUrl(key: string, expiresIn: number): Promise<string> {
        void expiresIn;
        return `/api/recordings/audio/${encodeURIComponent(key)}`;
    }

    async deleteFile(key: string): Promise<void> {
        try {
            const filePath = this.getFilePath(key);
            await unlink(filePath);
        } catch (error) {
            throw new Error(
                `Failed to delete file from local storage: ${error instanceof Error ? error.message : String(error)}`,
            );
        }
    }

    /**
     * Resolves a key to a real file below the user's folder, or null when it is
     * already gone. The storage root may be a symlink, but nothing below it
     * may, so a planted link can never redirect a deletion elsewhere.
     */
    private async locateOwnedFile(
        userId: string,
        key: string,
    ): Promise<string | null> {
        const segments = key.replace(/\\/g, "/").split("/");
        if (
            isAbsolute(key) ||
            key.includes("\0") ||
            segments.length < 2 ||
            segments[0] !== userId ||
            segments.some((part) => !part || part === "." || part === "..")
        ) {
            throw new StoragePathError();
        }

        // A missing root or user folder means the storage is not mounted, not
        // that the file is gone, so let that error through.
        const root = await realpath(this.baseDir);
        let current = root;
        for (const [index, segment] of segments.entries()) {
            current = join(current, segment);
            let entry: Stats;
            try {
                entry = await lstat(current);
            } catch (error) {
                if (index > 0 && isMissingFileError(error)) {
                    return null;
                }
                throw error;
            }
            const isLast = index === segments.length - 1;
            if (isLast ? !entry.isFile() : !entry.isDirectory()) {
                throw new StoragePathError();
            }
        }

        return current;
    }

    async assertOwnedFileDeletable(userId: string, key: string) {
        const filePath = await this.locateOwnedFile(userId, key);
        if (filePath) {
            await access(dirname(filePath), constants.W_OK | constants.X_OK);
        }
    }

    async deleteOwnedFile(userId: string, key: string) {
        const filePath = await this.locateOwnedFile(userId, key);
        if (!filePath) {
            return;
        }
        try {
            await unlink(filePath);
        } catch (error) {
            if (!isMissingFileError(error)) {
                throw error;
            }
        }
    }

    async isSameFile(firstKey: string, secondKey: string) {
        try {
            const [first, second] = await Promise.all(
                [firstKey, secondKey].map((key) =>
                    lstat(join(this.baseDir, key)),
                ),
            );
            return first.dev === second.dev && first.ino === second.ino;
        } catch (error) {
            if (isMissingFileError(error)) {
                return false;
            }
            throw error;
        }
    }

    async testConnection(): Promise<boolean> {
        try {
            await this.ensureBaseDir();
            const testKey = `test-${Date.now()}.txt`;
            const testBuffer = Buffer.from("test");
            await this.uploadFile(testKey, testBuffer, "text/plain");
            await this.deleteFile(testKey);
            return true;
        } catch {
            return false;
        }
    }
}
