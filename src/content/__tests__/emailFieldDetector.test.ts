import { describe, expect, it } from "vitest";
import {
  isEmailInputCandidate,
  isExcludedPageUrl,
  selectReplacementEmailCandidate,
  type EmailInputDescriptor,
  type EmailReplacementDescriptor,
} from "../emailFieldDetector";

function makeInput(overrides: Partial<EmailInputDescriptor> = {}): EmailInputDescriptor {
  return {
    tagName: "INPUT",
    type: "text",
    name: "",
    id: "",
    autocomplete: "",
    placeholder: "",
    ariaLabel: "",
    role: "",
    disabled: false,
    readOnly: false,
    ...overrides,
  };
}

describe("isExcludedPageUrl", () => {
  it("excludes non-http(s) URLs and malformed URLs", () => {
    expect(isExcludedPageUrl("chrome://extensions")).toBe(true);
    expect(isExcludedPageUrl("about:blank")).toBe(true);
    expect(isExcludedPageUrl("edge://flags")).toBe(true);
    expect(isExcludedPageUrl("file:///Users/test/signup.html")).toBe(true);
    expect(isExcludedPageUrl("chrome-extension://abcdef/popup.html")).toBe(true);
    expect(isExcludedPageUrl("")).toBe(true);
    expect(isExcludedPageUrl("not a url")).toBe(true);
  });

  it("excludes Fastmail webmail and subdomains", () => {
    expect(isExcludedPageUrl("https://fastmail.com/")).toBe(true);
    expect(isExcludedPageUrl("https://app.fastmail.com/mail/Inbox")).toBe(true);
    expect(isExcludedPageUrl("https://www.fastmail.com/signup")).toBe(true);
    expect(isExcludedPageUrl("https://fastmail.fm/login")).toBe(true);
    expect(isExcludedPageUrl("https://beta.fastmail.fm/mail/Inbox")).toBe(true);
  });

  it("allows normal http(s) websites including lookalike hosts", () => {
    expect(isExcludedPageUrl("https://linear.app/signup")).toBe(false);
    expect(isExcludedPageUrl("http://localhost:3000/register")).toBe(false);
    expect(isExcludedPageUrl("https://notfastmail.com/signup")).toBe(false);
    expect(isExcludedPageUrl("https://github.com/join")).toBe(false);
  });
});

describe("isEmailInputCandidate", () => {
  it("accepts type=email inputs", () => {
    expect(isEmailInputCandidate(makeInput({ type: "email" }))).toBe(true);
    expect(isEmailInputCandidate(makeInput({ type: "EMAIL" }))).toBe(true);
    expect(
      isEmailInputCandidate(makeInput({ type: "email", placeholder: "Search by email" })),
    ).toBe(true);
  });

  it("accepts text/empty inputs with autocomplete=email", () => {
    expect(isEmailInputCandidate(makeInput({ type: "text", autocomplete: "email" }))).toBe(true);
    expect(isEmailInputCandidate(makeInput({ type: "", autocomplete: "section-signup email" }))).toBe(
      true,
    );
  });

  it("accepts text inputs with clear email hints across attributes", () => {
    expect(isEmailInputCandidate(makeInput({ name: "email" }))).toBe(true);
    expect(isEmailInputCandidate(makeInput({ name: "e-mail" }))).toBe(true);
    expect(isEmailInputCandidate(makeInput({ name: "user_email" }))).toBe(true);
    expect(isEmailInputCandidate(makeInput({ name: "account[email]" }))).toBe(true);
    expect(isEmailInputCandidate(makeInput({ id: "userEmail" }))).toBe(true);
    expect(isEmailInputCandidate(makeInput({ id: "signupEmail" }))).toBe(true);
    expect(isEmailInputCandidate(makeInput({ id: "emailAddress" }))).toBe(true);
    expect(isEmailInputCandidate(makeInput({ id: "emailInput" }))).toBe(true);
    expect(isEmailInputCandidate(makeInput({ id: "emailaddress" }))).toBe(true);
    expect(isEmailInputCandidate(makeInput({ placeholder: "Enter your email address" }))).toBe(
      true,
    );
    expect(isEmailInputCandidate(makeInput({ ariaLabel: "Work E-mail" }))).toBe(true);
    expect(isEmailInputCandidate(makeInput({ type: "", name: "EMAIL_ADDRESS" }))).toBe(true);
  });

  it("rejects non-input elements, disabled, and readOnly inputs", () => {
    expect(isEmailInputCandidate(makeInput({ tagName: "TEXTAREA", name: "email" }))).toBe(false);
    expect(isEmailInputCandidate(makeInput({ type: "email", disabled: true }))).toBe(false);
    expect(isEmailInputCandidate(makeInput({ type: "email", readOnly: true }))).toBe(false);
  });

  it("rejects non-text/email input types", () => {
    const rejectedTypes = [
      "password",
      "hidden",
      "search",
      "checkbox",
      "radio",
      "submit",
      "button",
      "file",
      "number",
      "tel",
      "url",
      "date",
      "datetime-local",
      "month",
      "week",
      "time",
      "color",
      "range",
      "image",
      "reset",
    ];
    for (const type of rejectedTypes) {
      expect(isEmailInputCandidate(makeInput({ type, name: "email" }))).toBe(false);
    }
  });

  it("rejects searchboxes and sensitive autocomplete tokens", () => {
    expect(isEmailInputCandidate(makeInput({ type: "email", role: "searchbox" }))).toBe(false);
    expect(
      isEmailInputCandidate(makeInput({ type: "text", name: "email", autocomplete: "one-time-code" })),
    ).toBe(false);
    expect(
      isEmailInputCandidate(makeInput({ type: "email", autocomplete: "new-password" })),
    ).toBe(false);
    expect(
      isEmailInputCandidate(makeInput({ type: "email", autocomplete: "current-password" })),
    ).toBe(false);
    expect(
      isEmailInputCandidate(makeInput({ type: "text", name: "email", autocomplete: "cc-number" })),
    ).toBe(false);
    expect(
      isEmailInputCandidate(makeInput({ type: "text", name: "email", autocomplete: "cc-exp" })),
    ).toBe(false);
    expect(
      isEmailInputCandidate(makeInput({ type: "text", name: "email", autocomplete: "cc-csc" })),
    ).toBe(false);
  });

  it("rejects search/filter/query text inputs even if they mention email", () => {
    expect(isEmailInputCandidate(makeInput({ placeholder: "Search emails" }))).toBe(false);
    expect(isEmailInputCandidate(makeInput({ placeholder: "Filter by email" }))).toBe(false);
    expect(isEmailInputCandidate(makeInput({ name: "email_search" }))).toBe(false);
    expect(isEmailInputCandidate(makeInput({ id: "searchEmail" }))).toBe(false);
    expect(isEmailInputCandidate(makeInput({ ariaLabel: "Query email addresses" }))).toBe(false);
  });

  it("rejects unrelated words like voicemail, airmail, and generic text fields", () => {
    expect(isEmailInputCandidate(makeInput({ name: "voicemail" }))).toBe(false);
    expect(isEmailInputCandidate(makeInput({ id: "voicemailPin" }))).toBe(false);
    expect(isEmailInputCandidate(makeInput({ placeholder: "Airmail tracking" }))).toBe(false);
    expect(isEmailInputCandidate(makeInput({ name: "remail" }))).toBe(false);
    expect(isEmailInputCandidate(makeInput({ name: "username" }))).toBe(false);
    expect(isEmailInputCandidate(makeInput({ name: "firstName" }))).toBe(false);
    expect(isEmailInputCandidate(makeInput({ placeholder: "Mailing address" }))).toBe(false);
  });
});

describe("selectReplacementEmailCandidate", () => {
  const base: EmailReplacementDescriptor = {
    id: "signup-email",
    name: "email",
    autocomplete: "email",
    placeholder: "you@example.com",
    left: 20,
    top: 40,
    width: 240,
    height: 36,
  };

  it("prefers exact id match even when layout shifted", () => {
    const idx = selectReplacementEmailCandidate(base, [
      { ...base, id: "other", name: "other", top: 40 },
      { ...base, id: "signup-email", top: 260 },
    ]);
    expect(idx).toBe(1);
  });

  it("matches by exact name and breaks ties by nearest position", () => {
    const prev = { ...base, id: "" };
    const idx = selectReplacementEmailCandidate(prev, [
      { ...prev, top: 300 },
      { ...prev, top: 52 },
    ]);
    expect(idx).toBe(1);
  });

  it("matches a single visible email input within proximity when attributes differ", () => {
    const prev = { ...base, id: "", name: "", placeholder: "", autocomplete: "" };
    expect(
      selectReplacementEmailCandidate(prev, [{ ...prev, id: "hydrated-1", top: 80 }]),
    ).toBe(0);
  });

  it("returns -1 when no conservative match exists", () => {
    const prev = { ...base, id: "", name: "", placeholder: "", autocomplete: "" };
    expect(selectReplacementEmailCandidate(prev, [])).toBe(-1);
    expect(
      selectReplacementEmailCandidate(prev, [{ ...prev, id: "far-footer", top: 600 }]),
    ).toBe(-1);
  });
});
