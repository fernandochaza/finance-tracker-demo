import { randomUUID } from "node:crypto";

const TIME_TO_LIVE_MS = 30 * 60 * 1000;

export type StagedFile = { fileName: string; content: string; expiresAt: number };

/** Statements uploaded but not confirmed yet. Kept in memory only: a bank
 * statement should not be left behind in a temporary folder, and losing a
 * preview when the service restarts just means uploading the file again. */
export class StagedFiles {
  private readonly files = new Map<string, StagedFile>();

  add(fileName: string, content: string, now: Date): string {
    this.sweep(now);
    const id = randomUUID();
    this.files.set(id, { fileName, content, expiresAt: now.getTime() + TIME_TO_LIVE_MS });
    return id;
  }

  get(id: string, now: Date): StagedFile | undefined {
    this.sweep(now);
    return this.files.get(id);
  }

  remove(id: string): void {
    this.files.delete(id);
  }

  private sweep(now: Date): void {
    for (const [id, file] of this.files) {
      if (file.expiresAt <= now.getTime()) this.files.delete(id);
    }
  }
}
