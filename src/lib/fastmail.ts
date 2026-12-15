import { validateEmailPrefix } from "./domain";
import type {
  CreateMaskedEmailInput,
  FastmailAccount,
  MaskedEmail,
  MaskedEmailState,
  UpdateMaskedEmailInput,
} from "./types";

export const FASTMAIL_SESSION_URL = "https://api.fastmail.com/jmap/session";
export const JMAP_CORE_CAPABILITY = "urn:ietf:params:jmap:core";
export const MASKED_EMAIL_CAPABILITY = "https://www.fastmail.com/dev/maskedemail";

export class FastmailApiError extends Error {
  readonly status?: number;
  readonly code?: string;

  constructor(message: string, options?: { status?: number; code?: string }) {
    super(message);
    this.name = "FastmailApiError";
    this.status = options?.status;
    this.code = options?.code;
  }
}

export interface FastmailSessionInfo {
  username: string;
  apiUrl: string;
  jmapAccountId: string;
  accountName: string;
}

interface JmapSessionResponse {
  username?: string;
  apiUrl?: string;
  primaryAccounts?: Record<string, string>;
  accounts?: Record<
    string,
    {
      name?: string;
      isPersonal?: boolean;
      accountCapabilities?: Record<string, unknown>;
    }
  >;
}

interface JmapMethodResponse {
  methodResponses?: Array<[string, Record<string, unknown>, string]>;
}

/**
 * Ensures we only ever send Bearer tokens to HTTPS Fastmail endpoints.
 */
export function assertValidFastmailUrl(url: string): string {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new FastmailApiError("Invalid Fastmail API URL returned by session.");
  }

  if (parsed.protocol !== "https:") {
    throw new FastmailApiError("Fastmail API URL must use HTTPS.");
  }

  const host = parsed.hostname.toLowerCase();
  if (host !== "fastmail.com" && !host.endsWith(".fastmail.com")) {
    throw new FastmailApiError(`Refusing to send token to non-Fastmail host: ${host}`);
  }

  return parsed.toString();
}

function buildAuthHeaders(apiToken: string): Record<string, string> {
  return {
    Authorization: `Bearer ${apiToken.trim()}`,
    "Content-Type": "application/json; charset=utf-8",
  };
}

function parseMaskedEmail(raw: Record<string, unknown>): MaskedEmail {
  const validStates: MaskedEmailState[] = ["enabled", "disabled", "pending", "deleted"];
  const rawState = typeof raw.state === "string" ? raw.state : "enabled";
  const state: MaskedEmailState = validStates.includes(rawState as MaskedEmailState)
    ? (rawState as MaskedEmailState)
    : "enabled";

  return {
    id: String(raw.id ?? ""),
    email: String(raw.email ?? ""),
    state,
    forDomain: typeof raw.forDomain === "string" ? raw.forDomain : "",
    description: typeof raw.description === "string" ? raw.description : "",
    url: typeof raw.url === "string" ? raw.url : null,
    createdBy: typeof raw.createdBy === "string" ? raw.createdBy : "",
    createdAt: typeof raw.createdAt === "string" ? raw.createdAt : "",
    lastMessageAt: typeof raw.lastMessageAt === "string" ? raw.lastMessageAt : null,
  };
}

/**
 * Validates an API token by fetching the Fastmail JMAP session and verifying
 * that the Masked Email capability is enabled on the token.
 */
export async function fetchFastmailSession(
  apiToken: string,
  fetchImpl: typeof fetch = fetch,
): Promise<FastmailSessionInfo> {
  const token = apiToken.trim();
  if (!token) {
    throw new FastmailApiError("Please enter a Fastmail API token.");
  }

  let response: Response;
  try {
    response = await fetchImpl(FASTMAIL_SESSION_URL, {
      method: "GET",
      headers: buildAuthHeaders(token),
    });
  } catch (error) {
    throw new FastmailApiError(
      `Could not reach Fastmail: ${error instanceof Error ? error.message : String(error)}`,
    );
  }

  if (response.status === 401 || response.status === 403) {
    throw new FastmailApiError(
      "Invalid or expired API token. Check your token in Fastmail Settings → Privacy & Security → API tokens.",
      { status: response.status, code: "unauthorized" },
    );
  }

  if (!response.ok) {
    throw new FastmailApiError(`Fastmail session request failed (HTTP ${response.status}).`, {
      status: response.status,
    });
  }

  const data = (await response.json()) as JmapSessionResponse;
  const apiUrl = assertValidFastmailUrl(data.apiUrl ?? "");
  const jmapAccountId = data.primaryAccounts?.[MASKED_EMAIL_CAPABILITY];

  if (!jmapAccountId) {
    throw new FastmailApiError(
      'This API token does not have the "Masked Email" scope enabled. Create a token with Masked Email access in Fastmail.',
      { code: "missing_scope" },
    );
  }

  const accountEntry = data.accounts?.[jmapAccountId];
  const username = data.username || accountEntry?.name || jmapAccountId;
  const accountName = accountEntry?.name || username;

  return {
    username,
    apiUrl,
    jmapAccountId,
    accountName,
  };
}

async function executeJmapCall(
  account: Pick<FastmailAccount, "apiToken" | "apiUrl">,
  methodCalls: Array<[string, Record<string, unknown>, string]>,
  fetchImpl: typeof fetch = fetch,
): Promise<Array<[string, Record<string, unknown>, string]>> {
  const apiUrl = assertValidFastmailUrl(account.apiUrl);

  let response: Response;
  try {
    response = await fetchImpl(apiUrl, {
      method: "POST",
      headers: buildAuthHeaders(account.apiToken),
      body: JSON.stringify({
        using: [JMAP_CORE_CAPABILITY, MASKED_EMAIL_CAPABILITY],
        methodCalls,
      }),
    });
  } catch (error) {
    throw new FastmailApiError(
      `Network error contacting Fastmail: ${error instanceof Error ? error.message : String(error)}`,
    );
  }

  if (response.status === 401 || response.status === 403) {
    throw new FastmailApiError(
      "Authentication failed. Your Fastmail API token may have been revoked.",
      { status: response.status, code: "unauthorized" },
    );
  }

  if (!response.ok) {
    throw new FastmailApiError(`Fastmail API error (HTTP ${response.status}).`, {
      status: response.status,
    });
  }

  const payload = (await response.json()) as JmapMethodResponse;
  if (!Array.isArray(payload.methodResponses)) {
    throw new FastmailApiError("Unexpected JMAP response from Fastmail.");
  }

  return payload.methodResponses;
}

function extractJmapError(response: [string, Record<string, unknown>, string]): FastmailApiError | null {
  const [name, args] = response;
  if (name === "error") {
    const type = typeof args.type === "string" ? args.type : "unknown";
    const description =
      typeof args.description === "string" ? args.description : `Fastmail JMAP error: ${type}`;
    return new FastmailApiError(description, { code: type });
  }
  return null;
}

/**
 * Fetches all masked email addresses for the given Fastmail account.
 */
export async function listMaskedEmails(
  account: Pick<FastmailAccount, "apiToken" | "apiUrl" | "jmapAccountId">,
  fetchImpl: typeof fetch = fetch,
): Promise<MaskedEmail[]> {
  const responses = await executeJmapCall(
    account,
    [
      [
        "MaskedEmail/get",
        {
          accountId: account.jmapAccountId,
          ids: null,
        },
        "list",
      ],
    ],
    fetchImpl,
  );

  const first = responses[0];
  if (!first) {
    throw new FastmailApiError("Empty JMAP response while listing masked emails.");
  }

  const jmapError = extractJmapError(first);
  if (jmapError) throw jmapError;

  const [, args] = first;
  const list = Array.isArray(args.list) ? (args.list as Array<Record<string, unknown>>) : [];

  return list
    .map(parseMaskedEmail)
    .sort((a, b) => (b.createdAt > a.createdAt ? 1 : b.createdAt < a.createdAt ? -1 : 0));
}

/**
 * Creates a new masked email address in the given Fastmail account.
 */
export async function createMaskedEmail(
  account: Pick<FastmailAccount, "apiToken" | "apiUrl" | "jmapAccountId">,
  input: CreateMaskedEmailInput = {},
  fetchImpl: typeof fetch = fetch,
): Promise<MaskedEmail> {
  const prefix = input.emailPrefix?.trim() ?? "";
  const prefixError = validateEmailPrefix(prefix);
  if (prefixError) {
    throw new FastmailApiError(prefixError, { code: "invalid_prefix" });
  }

  const createPayload: Record<string, unknown> = {
    state: input.state ?? "enabled",
    forDomain: input.forDomain?.trim() ?? "",
    description: input.description?.trim() ?? "",
  };

  if (prefix) {
    createPayload.emailPrefix = prefix;
  }

  const clientId = "new-masked-email";
  const responses = await executeJmapCall(
    account,
    [
      [
        "MaskedEmail/set",
        {
          accountId: account.jmapAccountId,
          create: {
            [clientId]: createPayload,
          },
        },
        "create",
      ],
    ],
    fetchImpl,
  );

  const first = responses[0];
  if (!first) {
    throw new FastmailApiError("Empty JMAP response while creating masked email.");
  }

  const jmapError = extractJmapError(first);
  if (jmapError) throw jmapError;

  const [, args] = first;
  const notCreated = args.notCreated as Record<string, { type?: string; description?: string }> | undefined;
  const failure = notCreated?.[clientId];
  if (failure) {
    throw new FastmailApiError(
      failure.description || `Could not create masked email (${failure.type ?? "unknown error"}).`,
      { code: failure.type },
    );
  }

  const createdMap = args.created as Record<string, Record<string, unknown>> | undefined;
  const created = createdMap?.[clientId];
  if (!created) {
    throw new FastmailApiError("Fastmail did not return the created masked email.");
  }

  // Fastmail returns server-generated fields (id, email, createdAt, etc.) in `created[clientId]`,
  // while echoing/omitting client-supplied fields depending on JMAP server behavior.
  return parseMaskedEmail({
    state: createPayload.state,
    forDomain: createPayload.forDomain,
    description: createPayload.description,
    ...created,
  });
}

/**
 * Updates fields (state, forDomain, description) on an existing masked email.
 */
export async function updateMaskedEmail(
  account: Pick<FastmailAccount, "apiToken" | "apiUrl" | "jmapAccountId">,
  maskedEmailId: string,
  patch: UpdateMaskedEmailInput,
  fetchImpl: typeof fetch = fetch,
): Promise<void> {
  const updateBody: Record<string, unknown> = {};
  if (patch.state !== undefined) updateBody.state = patch.state;
  if (patch.forDomain !== undefined) updateBody.forDomain = patch.forDomain.trim();
  if (patch.description !== undefined) updateBody.description = patch.description.trim();

  const responses = await executeJmapCall(
    account,
    [
      [
        "MaskedEmail/set",
        {
          accountId: account.jmapAccountId,
          update: {
            [maskedEmailId]: updateBody,
          },
        },
        "update",
      ],
    ],
    fetchImpl,
  );

  const first = responses[0];
  if (!first) {
    throw new FastmailApiError("Empty JMAP response while updating masked email.");
  }

  const jmapError = extractJmapError(first);
  if (jmapError) throw jmapError;

  const [, args] = first;
  const notUpdated = args.notUpdated as Record<string, { type?: string; description?: string }> | undefined;
  const failure = notUpdated?.[maskedEmailId];
  if (failure) {
    throw new FastmailApiError(
      failure.description || `Could not update masked email (${failure.type ?? "unknown error"}).`,
      { code: failure.type },
    );
  }
}

/**
 * Permanently destroys a masked email that has never received messages.
 * Fastmail rejects destroy if the address has received mail; use `updateMaskedEmail(..., { state: "deleted" })` instead.
 */
export async function destroyMaskedEmail(
  account: Pick<FastmailAccount, "apiToken" | "apiUrl" | "jmapAccountId">,
  maskedEmailId: string,
  fetchImpl: typeof fetch = fetch,
): Promise<void> {
  const responses = await executeJmapCall(
    account,
    [
      [
        "MaskedEmail/set",
        {
          accountId: account.jmapAccountId,
          destroy: [maskedEmailId],
        },
        "destroy",
      ],
    ],
    fetchImpl,
  );

  const first = responses[0];
  if (!first) {
    throw new FastmailApiError("Empty JMAP response while destroying masked email.");
  }

  const jmapError = extractJmapError(first);
  if (jmapError) throw jmapError;

  const [, args] = first;
  const notDestroyed = args.notDestroyed as
    | Record<string, { type?: string; description?: string }>
    | undefined;
  const failure = notDestroyed?.[maskedEmailId];
  if (failure) {
    throw new FastmailApiError(
      failure.description || `Could not permanently delete masked email (${failure.type ?? "unknown error"}).`,
      { code: failure.type },
    );
  }
}
