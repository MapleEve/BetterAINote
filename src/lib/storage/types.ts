/** A storage key that does not resolve to a plain file in the user's folder. */
export class StoragePathError extends Error {
    constructor() {
        super("Storage key is outside the user's storage folder");
        this.name = "StoragePathError";
    }
}

/**
 * Storage provider interface
 * Abstracts the mounted local recordings directory
 */
export interface StorageProvider {
    /**
     * Upload a file to storage
     * @param key - The storage key/path
     * @param buffer - File data as Buffer
     * @param contentType - MIME type of the file
     * @returns The storage path/key
     */
    uploadFile(
        key: string,
        buffer: Buffer,
        contentType: string,
    ): Promise<string>;

    /**
     * Download a file from storage
     * @param key - The storage key/path
     * @returns File data as Buffer
     */
    downloadFile(key: string): Promise<Buffer>;

    /**
     * Get a signed/temporary URL for file access
     * @param key - The storage key/path
     * @param expiresIn - Expiry time in seconds
     * @returns Signed URL or local file path
     */
    getSignedUrl(key: string, expiresIn: number): Promise<string>;

    /**
     * Delete a file from storage
     * @param key - The storage key/path
     */
    deleteFile(key: string): Promise<void>;

    /**
     * Check that a user's file could be deleted, without changing anything.
     * Resolves when the file is already gone.
     * @throws StoragePathError when the key is not inside the user's folder
     */
    assertOwnedFileDeletable(userId: string, key: string): Promise<void>;

    /**
     * Delete a file from the user's own folder. Deleting a file that is
     * already gone succeeds, so retries are safe.
     * @throws StoragePathError when the key is not inside the user's folder
     */
    deleteOwnedFile(userId: string, key: string): Promise<void>;

    /**
     * Whether two keys resolve to the same existing file.
     */
    isSameFile(firstKey: string, secondKey: string): Promise<boolean>;

    /**
     * Test storage connection
     * @returns True if connection is successful
     */
    testConnection(): Promise<boolean>;
}
