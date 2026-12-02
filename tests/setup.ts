import { afterAll } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// Never use the owner's media archive or a real provider transport in tests.
const archive = mkdtempSync(join(tmpdir(), "socialplug-test-media-"));
process.env.MEDIA_ARCHIVE_DIR = archive;
globalThis.fetch = async () => {
  throw new Error("Provider transport must be simulated in tests");
};
afterAll(() => rmSync(archive, { recursive: true, force: true }));
