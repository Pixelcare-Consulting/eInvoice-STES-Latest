const fs = require('fs');
const path = require('path');

const fsPromises = fs.promises;

// Bump when the fields extracted for the outbound list change, so old entries are dropped.
const CACHE_VERSION = 1;
const DEFAULT_CONCURRENCY = 8;
const SAVE_DELAY_MS = 2000;
const MAX_UNSEEN_MS = 30 * 24 * 60 * 60 * 1000; // forget files not seen for 30 days

/**
 * Remembers the few display fields the outbound list reads from each Excel file,
 * so an unchanged file is opened only once.
 *
 * An entry is reused only while the file's size and modified time are the same.
 * Submission and preview do not use this cache: they always read the Excel file.
 */
class ExcelSummaryCache {
    constructor({ cacheFile = null, concurrency = DEFAULT_CONCURRENCY } = {}) {
        this.cacheFile = cacheFile;
        this.concurrency = concurrency;
        this.entries = new Map();
        this.pending = new Map();
        this.active = 0;
        this.waiting = [];
        this.loadPromise = null;
        this.saveTimer = null;
        this.dirty = false;
    }

    /**
     * @param {string} filePath
     * @param {fs.Stats} stats - Current stats of the file
     * @param {(filePath: string) => Promise<Object>} readSummary - Reads the fields; must return JSON-safe data
     */
    async get(filePath, stats, readSummary) {
        await this.load();

        const { size, mtimeMs } = stats;
        const entry = this.entries.get(filePath);
        if (entry && entry.size === size && entry.mtimeMs === mtimeMs) {
            entry.seenAt = Date.now();
            return structuredClone(entry.summary);
        }

        // Overlapping requests (such as a retry after a timeout) share one read per file
        const key = `${filePath}|${size}|${mtimeMs}`;
        let read = this.pending.get(key);
        if (!read) {
            read = this.withSlot(() => readSummary(filePath))
                .then(summary => {
                    this.entries.set(filePath, { size, mtimeMs, seenAt: Date.now(), summary });
                    this.scheduleSave();
                    return summary;
                })
                .finally(() => this.pending.delete(key));
            this.pending.set(key, read);
        }
        return structuredClone(await read);
    }

    async withSlot(task) {
        if (this.active >= this.concurrency) {
            // The finishing task hands its slot over, so active is not changed here
            await new Promise(resolve => this.waiting.push(resolve));
        } else {
            this.active++;
        }
        try {
            return await task();
        } finally {
            const next = this.waiting.shift();
            if (next) next();
            else this.active--;
        }
    }

    load() {
        if (!this.loadPromise) this.loadPromise = this.readCacheFile();
        return this.loadPromise;
    }

    async readCacheFile() {
        if (!this.cacheFile) return;
        try {
            const saved = JSON.parse(await fsPromises.readFile(this.cacheFile, 'utf8'));
            if (saved.version === CACHE_VERSION) this.entries = new Map(saved.entries);
        } catch (error) {
            // A missing or damaged cache only means the files are read again
            if (error.code !== 'ENOENT') {
                console.warn('Ignoring unreadable Excel summary cache:', error.message);
            }
        }
    }

    scheduleSave() {
        this.dirty = true;
        if (!this.cacheFile || this.saveTimer) return;
        this.saveTimer = setTimeout(async () => {
            this.dirty = false;
            await this.save();
            this.saveTimer = null;
            if (this.dirty) this.scheduleSave();
        }, SAVE_DELAY_MS);
        this.saveTimer.unref();
    }

    async save() {
        try {
            const oldest = Date.now() - MAX_UNSEEN_MS;
            for (const [filePath, entry] of this.entries) {
                if (entry.seenAt < oldest) this.entries.delete(filePath);
            }

            await fsPromises.mkdir(path.dirname(this.cacheFile), { recursive: true });
            const tempFile = `${this.cacheFile}.${process.pid}.tmp`;
            await fsPromises.writeFile(tempFile, JSON.stringify({
                version: CACHE_VERSION,
                entries: Array.from(this.entries)
            }));
            await fsPromises.rename(tempFile, this.cacheFile);
        } catch (error) {
            console.warn('Could not save Excel summary cache:', error.message);
        }
    }
}

module.exports = { ExcelSummaryCache };
