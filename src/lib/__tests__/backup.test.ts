import { describe, expect, it } from "vitest";
import {
  ALL_ACCOUNTS_FILTER,
  BACKUP_FORMAT,
  BACKUP_KDF,
  BACKUP_VERSION,
  BackupError,
  DEFAULT_PBKDF2_ITERATIONS,
  buildBackupFilename,
  exportBackup,
  inspectBackup,
  mergeAccounts,
  parseBackup,
  parsePlaintextBackup,
} from "../backup";
import type { ExtensionSettings, FastmailAccount } from "../types";

const SAMPLE_ACCOUNTS: FastmailAccount[] = [
  {
    id: "acc-personal",
    label: "Personal",
    username: "alex@example.com",
    apiToken: "fmu1-secret-personal-token",
    jmapAccountId: "u1",
    apiUrl: "https://api.fastmail.com/jmap/api/",
    addedAt: "2026-01-01T00:00:00Z",
    defaultMaskDomain: "relay.example.com",
  },
  {
    id: "acc-work",
    label: "Work",
    username: "alex@acme.example",
    apiToken: "fmu1-secret-work-token",
    jmapAccountId: "u2",
    apiUrl: "https://fastmail.com/jmap/api/",
    addedAt: "2026-01-02T00:00:00Z",
  },
];

const SAMPLE_SETTINGS: ExtensionSettings = {
  displayMode: "popup",
  remoteFaviconFallback: true,
  theme: "dark",
  inlineEmailHelper: true,
  inlineShowExisting: false,
  autoPrefixAddresses: true,
  chromeSyncEnabled: true,
};

describe("exportBackup & parseBackup (plaintext)", () => {
  it("round-trips accounts, selectedAccountId, and settings while omitting chromeSyncEnabled", async () => {
    const raw = await exportBackup({
      accounts: SAMPLE_ACCOUNTS,
      selectedAccountId: "acc-work",
      settings: SAMPLE_SETTINGS,
    });

    const decodedRaw = JSON.parse(raw) as Record<string, unknown>;
    expect(decodedRaw.format).toBe(BACKUP_FORMAT);
    expect(decodedRaw.version).toBe(BACKUP_VERSION);
    expect(decodedRaw.encrypted).toBe(false);
    expect(decodedRaw.settings).not.toHaveProperty("chromeSyncEnabled");

    const parsed = await parseBackup(raw);
    expect(parsed.format).toBe(BACKUP_FORMAT);
    expect(parsed.version).toBe(BACKUP_VERSION);
    expect(parsed.encrypted).toBe(false);
    expect(parsed.accounts).toEqual(SAMPLE_ACCOUNTS);
    expect(parsed.selectedAccountId).toBe("acc-work");
    expect(parsed.settings).toEqual({
      displayMode: "popup",
      remoteFaviconFallback: true,
      theme: "dark",
      inlineEmailHelper: true,
      inlineShowExisting: false,
      autoPrefixAddresses: true,
    });
    expect("chromeSyncEnabled" in parsed.settings).toBe(false);
  });

  it("treats empty passphrase as plaintext and preserves ALL_ACCOUNTS_FILTER", async () => {
    const raw = await exportBackup(
      {
        accounts: SAMPLE_ACCOUNTS,
        selectedAccountId: ALL_ACCOUNTS_FILTER,
        settings: SAMPLE_SETTINGS,
      },
      "",
    );

    const inspection = inspectBackup(raw);
    expect(inspection).toEqual({
      valid: true,
      encrypted: false,
      accountCount: 2,
      inlineEmailHelper: true,
    });

    const parsed = await parseBackup(raw);
    expect(parsed.selectedAccountId).toBe(ALL_ACCOUNTS_FILTER);
  });

  it("normalizes invalid selectedAccountId, assigns missing id/addedAt, and allows 0 accounts", async () => {
    const missingIdsRaw = JSON.stringify({
      format: BACKUP_FORMAT,
      version: BACKUP_VERSION,
      encrypted: false,
      exportedAt: "2026-12-15T00:00:00Z",
      accounts: [
        {
          label: "Fresh",
          username: "fresh@example.com",
          apiToken: "fmu1-fresh",
          jmapAccountId: "u9",
          apiUrl: "https://api.fastmail.com/jmap/api/",
        },
      ],
      selectedAccountId: "does-not-exist",
      settings: { theme: "light", chromeSyncEnabled: true },
    });

    const parsed = await parseBackup(missingIdsRaw);
    expect(parsed.accounts).toHaveLength(1);
    expect(parsed.accounts[0]!.id).toMatch(/^[0-9a-f-]{36}$/i);
    expect(parsed.accounts[0]!.addedAt.length).toBeGreaterThan(0);
    expect(parsed.selectedAccountId).toBe(parsed.accounts[0]!.id);
    expect(parsed.settings).toEqual({
      displayMode: "sidepanel",
      remoteFaviconFallback: false,
      theme: "light",
      inlineEmailHelper: false,
      inlineShowExisting: true,
      autoPrefixAddresses: false,
    });

    const emptyRaw = await exportBackup({
      accounts: [],
      selectedAccountId: null,
      settings: SAMPLE_SETTINGS,
    });
    const parsedEmpty = await parseBackup(emptyRaw);
    expect(parsedEmpty.accounts).toEqual([]);
    expect(parsedEmpty.selectedAccountId).toBeNull();
  });
});

describe("exportBackup & parseBackup (encrypted)", () => {
  it("encrypts with PBKDF2-SHA256 + AES-256-GCM and round-trips with the right passphrase", async () => {
    const raw = await exportBackup(
      {
        accounts: SAMPLE_ACCOUNTS,
        selectedAccountId: "acc-personal",
        settings: SAMPLE_SETTINGS,
      },
      "correct horse battery staple",
      10_000,
    );

    expect(raw).not.toContain("fmu1-secret-personal-token");
    expect(raw).not.toContain("fmu1-secret-work-token");
    expect(raw).not.toContain("alex@example.com");
    expect(raw).not.toContain("alex@acme.example");

    const envelope = JSON.parse(raw) as Record<string, unknown>;
    expect(envelope.format).toBe(BACKUP_FORMAT);
    expect(envelope.version).toBe(BACKUP_VERSION);
    expect(envelope.encrypted).toBe(true);
    expect(envelope.kdf).toBe(BACKUP_KDF);
    expect(envelope.iterations).toBe(10_000);
    expect(typeof envelope.salt).toBe("string");
    expect(typeof envelope.iv).toBe("string");
    expect(typeof envelope.ciphertext).toBe("string");

    expect(inspectBackup(raw)).toEqual({ valid: true, encrypted: true });

    const parsed = await parseBackup(raw, "correct horse battery staple");
    expect(parsed.accounts).toEqual(SAMPLE_ACCOUNTS);
    expect(parsed.selectedAccountId).toBe("acc-personal");
    expect(parsed.settings.theme).toBe("dark");
  });

  it("does not trim passphrases (whitespace-only passphrase encrypts and requires exact match)", async () => {
    const raw = await exportBackup(
      {
        accounts: SAMPLE_ACCOUNTS,
        selectedAccountId: "acc-personal",
        settings: SAMPLE_SETTINGS,
      },
      "   ",
      10_000,
    );

    expect(inspectBackup(raw)).toEqual({ valid: true, encrypted: true });

    await expect(parseBackup(raw, "  ")).rejects.toMatchObject({
      name: "BackupError",
      code: "decrypt_failed",
    });

    const parsed = await parseBackup(raw, "   ");
    expect(parsed.accounts).toHaveLength(2);
  });

  it("throws passphrase_required when decrypting without a passphrase", async () => {
    const raw = await exportBackup(
      {
        accounts: SAMPLE_ACCOUNTS,
        selectedAccountId: "acc-personal",
        settings: SAMPLE_SETTINGS,
      },
      "my-passphrase",
      10_000,
    );

    await expect(parseBackup(raw)).rejects.toSatisfy(
      (err: unknown) => err instanceof BackupError && err.code === "passphrase_required",
    );
    await expect(parseBackup(raw, "")).rejects.toSatisfy(
      (err: unknown) => err instanceof BackupError && err.code === "passphrase_required",
    );
  });

  it("throws decrypt_failed on wrong passphrase or tampered ciphertext", async () => {
    const raw = await exportBackup(
      {
        accounts: SAMPLE_ACCOUNTS,
        selectedAccountId: "acc-personal",
        settings: SAMPLE_SETTINGS,
      },
      "right-passphrase",
      10_000,
    );

    await expect(parseBackup(raw, "wrong-passphrase")).rejects.toSatisfy(
      (err: unknown) => err instanceof BackupError && err.code === "decrypt_failed",
    );

    const tampered = JSON.parse(raw) as Record<string, unknown>;
    const originalCipher = tampered.ciphertext as string;
    const flippedChar = originalCipher[0] === "A" ? "B" : "A";
    tampered.ciphertext = flippedChar + originalCipher.slice(1);

    await expect(parseBackup(JSON.stringify(tampered), "right-passphrase")).rejects.toSatisfy(
      (err: unknown) => err instanceof BackupError && err.code === "decrypt_failed",
    );
  });

  it("uses 600_000 iterations by default and rejects out-of-range iterations", async () => {
    expect(DEFAULT_PBKDF2_ITERATIONS).toBe(600_000);

    const lowIterEnvelope = JSON.stringify({
      format: BACKUP_FORMAT,
      version: BACKUP_VERSION,
      encrypted: true,
      kdf: BACKUP_KDF,
      iterations: 9_999,
      salt: "AAAAAAAAAAAAAAAAAAAAAA==",
      iv: "AAAAAAAAAAAAAAAA",
      ciphertext: "AAAA",
    });

    expect(inspectBackup(lowIterEnvelope)).toEqual({
      valid: false,
      errorCode: "invalid_format",
    });
    await expect(parseBackup(lowIterEnvelope, "pass")).rejects.toSatisfy(
      (err: unknown) => err instanceof BackupError && err.code === "invalid_format",
    );

    const highIterEnvelope = JSON.stringify({
      format: BACKUP_FORMAT,
      version: BACKUP_VERSION,
      encrypted: true,
      kdf: BACKUP_KDF,
      iterations: 2_000_001,
      salt: "AAAAAAAAAAAAAAAAAAAAAA==",
      iv: "AAAAAAAAAAAAAAAA",
      ciphertext: "AAAA",
    });

    expect(inspectBackup(highIterEnvelope)).toEqual({
      valid: false,
      errorCode: "invalid_format",
    });
    await expect(parseBackup(highIterEnvelope, "pass")).rejects.toSatisfy(
      (err: unknown) => err instanceof BackupError && err.code === "invalid_format",
    );
  });
});

describe("inspectBackup", () => {
  it("reports invalid_json, invalid_format, and unsupported_version accurately", () => {
    expect(inspectBackup("{not valid json")).toEqual({
      valid: false,
      errorCode: "invalid_json",
    });
    expect(inspectBackup("[]")).toEqual({
      valid: false,
      errorCode: "invalid_format",
    });
    expect(inspectBackup(JSON.stringify({ format: "other", version: 1, encrypted: false }))).toEqual({
      valid: false,
      errorCode: "invalid_format",
    });
    expect(
      inspectBackup(JSON.stringify({ format: BACKUP_FORMAT, version: 2, encrypted: false, accounts: [] })),
    ).toEqual({
      valid: false,
      errorCode: "unsupported_version",
    });
    expect(
      inspectBackup(JSON.stringify({ format: BACKUP_FORMAT, version: 1, encrypted: false, accounts: "nope" })),
    ).toEqual({
      valid: false,
      errorCode: "invalid_format",
    });
    expect(
      inspectBackup(
        JSON.stringify({
          format: BACKUP_FORMAT,
          version: 1,
          encrypted: true,
          kdf: "PBKDF2-SHA256",
          iterations: 600_000,
          salt: "",
          iv: "iv",
          ciphertext: "ct",
        }),
      ),
    ).toEqual({
      valid: false,
      errorCode: "invalid_format",
    });
  });
});

describe("strict Fastmail API URL validation on import", () => {
  const makeBackupWithUrl = (apiUrl: string) =>
    JSON.stringify({
      format: BACKUP_FORMAT,
      version: BACKUP_VERSION,
      encrypted: false,
      exportedAt: "2026-12-15T00:00:00Z",
      accounts: [
        {
          id: "acc-1",
          label: "Test",
          username: "user@example.com",
          apiToken: "fmu1-token",
          jmapAccountId: "u1",
          apiUrl,
          addedAt: "2026-01-01T00:00:00Z",
        },
      ],
      selectedAccountId: "acc-1",
      settings: {},
    });

  it("rejects non-Fastmail hosts and non-HTTPS Fastmail URLs", async () => {
    const disallowedUrls = [
      "https://evil.example.com/jmap/api/",
      "http://api.fastmail.com/jmap/api/",
      "https://notfastmail.com/jmap/api/",
      "https://fastmail.com.evil.example/jmap/api/",
      "javascript:alert(1)",
      "not-a-url",
    ];

    for (const badUrl of disallowedUrls) {
      await expect(parseBackup(makeBackupWithUrl(badUrl))).rejects.toSatisfy(
        (err: unknown) => err instanceof BackupError && err.code === "invalid_format",
      );
    }
  });

  it("accepts HTTPS fastmail.com and *.fastmail.com URLs", async () => {
    const allowedUrls = [
      "https://api.fastmail.com/jmap/api/",
      "https://fastmail.com/jmap/api/",
      "https://eu.api.fastmail.com/jmap/api/",
    ];

    for (const goodUrl of allowedUrls) {
      const parsed = await parseBackup(makeBackupWithUrl(goodUrl));
      expect(parsed.accounts).toHaveLength(1);
      expect(parsed.accounts[0]!.apiUrl).toBe(goodUrl);
    }
  });
});

describe("mergeAccounts", () => {
  it("preserves incoming order and IDs when existing is empty", () => {
    const result = mergeAccounts([], SAMPLE_ACCOUNTS);
    expect(result).toEqual({
      accounts: SAMPLE_ACCOUNTS,
      added: 2,
      updated: 0,
    });
  });

  it("updates matching (jmapAccountId, username) accounts in place and appends new accounts", () => {
    const existing: FastmailAccount[] = [
      {
        id: "local-personal-id",
        label: "Old Personal",
        username: "alex@example.com",
        apiToken: "old-token",
        jmapAccountId: "u1",
        apiUrl: "https://api.fastmail.com/jmap/api/",
        addedAt: "2025-05-01T00:00:00Z",
        defaultMaskDomain: "old.relay.example",
      },
      {
        id: "local-keep-id",
        label: "Existing Only",
        username: "keep@example.com",
        apiToken: "keep-token",
        jmapAccountId: "u9",
        apiUrl: "https://api.fastmail.com/jmap/api/",
        addedAt: "2025-06-01T00:00:00Z",
      },
    ];

    const incoming: FastmailAccount[] = [
      {
        id: "imported-personal-id",
        label: "Renamed Personal",
        username: "alex@example.com",
        apiToken: "new-token",
        jmapAccountId: "u1",
        apiUrl: "https://eu.api.fastmail.com/jmap/api/",
        addedAt: "2026-12-01T00:00:00Z",
        defaultMaskDomain: "new.relay.example",
      },
      {
        id: "imported-work-id",
        label: "Work",
        username: "alex@acme.example",
        apiToken: "work-token",
        jmapAccountId: "u2",
        apiUrl: "https://api.fastmail.com/jmap/api/",
        addedAt: "2026-12-02T00:00:00Z",
      },
    ];

    const result = mergeAccounts(existing, incoming);
    expect(result.added).toBe(1);
    expect(result.updated).toBe(1);
    expect(result.accounts).toEqual([
      {
        id: "local-personal-id",
        label: "Renamed Personal",
        username: "alex@example.com",
        apiToken: "new-token",
        jmapAccountId: "u1",
        apiUrl: "https://eu.api.fastmail.com/jmap/api/",
        addedAt: "2025-05-01T00:00:00Z",
        defaultMaskDomain: "new.relay.example",
      },
      existing[1]!,
      incoming[1]!,
    ]);
  });

  it("avoids ID collisions when a distinct incoming account reuses an existing local ID", () => {
    const existing: FastmailAccount[] = [SAMPLE_ACCOUNTS[0]!];
    const collidingIncoming: FastmailAccount[] = [
      {
        ...SAMPLE_ACCOUNTS[1]!,
        id: SAMPLE_ACCOUNTS[0]!.id,
      },
    ];

    const result = mergeAccounts(existing, collidingIncoming);
    expect(result.added).toBe(1);
    expect(result.updated).toBe(0);
    expect(result.accounts).toHaveLength(2);
    expect(result.accounts[0]!.id).toBe(SAMPLE_ACCOUNTS[0]!.id);
    expect(result.accounts[1]!.id).not.toBe(SAMPLE_ACCOUNTS[0]!.id);
  });
});

describe("parsePlaintextBackup", () => {
  it("synchronously parses and validates an unencrypted dummy backup", async () => {
    const raw = await exportBackup(
      {
        accounts: SAMPLE_ACCOUNTS,
        selectedAccountId: SAMPLE_ACCOUNTS[0]!.id,
        settings: {
          displayMode: "popup",
          remoteFaviconFallback: false,
          theme: "dark",
          inlineEmailHelper: true,
          inlineShowExisting: true,
          autoPrefixAddresses: false,
          chromeSyncEnabled: false,
        },
      },
      undefined,
    );

    const parsed = parsePlaintextBackup(raw);
    expect(parsed.accounts).toHaveLength(2);
    expect(parsed.settings.inlineEmailHelper).toBe(true);
    expect(parsed.selectedAccountId).toBe(SAMPLE_ACCOUNTS[0]!.id);
  });

  it("rejects encrypted backups synchronously", async () => {
    const encrypted = await exportBackup(
      {
        accounts: SAMPLE_ACCOUNTS,
        selectedAccountId: SAMPLE_ACCOUNTS[0]!.id,
        settings: {
          displayMode: "sidepanel",
          remoteFaviconFallback: false,
          theme: "system",
          inlineEmailHelper: false,
          inlineShowExisting: true,
          autoPrefixAddresses: false,
          chromeSyncEnabled: false,
        },
      },
      "dummy-passphrase",
      10_000,
    );

    expect(() => parsePlaintextBackup(encrypted)).toThrowError(BackupError);
  });

  it("rejects malformed JSON and unsupported versions synchronously", () => {
    expect(() => parsePlaintextBackup("{not-json")).toThrowError(BackupError);
    expect(() =>
      parsePlaintextBackup(
        JSON.stringify({
          format: BACKUP_FORMAT,
          version: 99,
          encrypted: false,
          accounts: [],
          settings: {},
        }),
      ),
    ).toThrowError(BackupError);
  });
});

describe("buildBackupFilename", () => {
  it("formats masquerade-backup-YYYY-MM-DD.json", () => {
    expect(buildBackupFilename(new Date("2026-12-15T12:34:56Z"))).toBe(
      "masquerade-backup-2026-12-15.json",
    );
  });
});
