export const INLINE_SCRIPT_ID = "fme-inline-email-helper";
export const INLINE_HOST_ORIGINS = ["https://*/*", "http://*/*"];

function isFastmailHost(hostname: string): boolean {
  const lower = hostname.toLowerCase();
  return (
    lower === "fastmail.com" ||
    lower.endsWith(".fastmail.com") ||
    lower === "fastmail.fm" ||
    lower.endsWith(".fastmail.fm")
  );
}

function isEligiblePageUrl(urlString: string): boolean {
  try {
    const parsed = new URL(urlString);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return false;
    }
    if (!parsed.hostname) {
      return false;
    }
    return !isFastmailHost(parsed.hostname);
  } catch {
    return false;
  }
}

export async function hasInlineHostPermission(): Promise<boolean> {
  if (typeof chrome === "undefined" || typeof chrome.permissions?.contains !== "function") {
    return false;
  }
  try {
    return await chrome.permissions.contains({ origins: INLINE_HOST_ORIGINS });
  } catch {
    return false;
  }
}

export async function requestInlineHostPermission(): Promise<boolean> {
  if (typeof chrome === "undefined" || typeof chrome.permissions?.request !== "function") {
    return false;
  }
  try {
    return await chrome.permissions.request({ origins: INLINE_HOST_ORIGINS });
  } catch {
    return false;
  }
}

export async function removeInlineHostPermission(): Promise<boolean> {
  if (typeof chrome === "undefined" || typeof chrome.permissions?.remove !== "function") {
    return false;
  }
  try {
    return await chrome.permissions.remove({ origins: INLINE_HOST_ORIGINS });
  } catch {
    return false;
  }
}

export async function syncInlineContentScript(enabled: boolean): Promise<void> {
  if (
    typeof chrome === "undefined" ||
    typeof chrome.scripting?.getRegisteredContentScripts !== "function"
  ) {
    return;
  }

  try {
    const registered = await chrome.scripting.getRegisteredContentScripts({
      ids: [INLINE_SCRIPT_ID],
    });
    const isRegistered = registered.some((script) => script.id === INLINE_SCRIPT_ID);
    const shouldRegister = enabled && (await hasInlineHostPermission());

    if (shouldRegister) {
      const descriptor: chrome.scripting.RegisteredContentScript = {
        id: INLINE_SCRIPT_ID,
        js: ["content.js"],
        matches: INLINE_HOST_ORIGINS,
        runAt: "document_end",
        allFrames: true,
        persistAcrossSessions: true,
      };
      if (isRegistered && typeof chrome.scripting.updateContentScripts === "function") {
        await chrome.scripting.updateContentScripts([descriptor]);
      } else if (!isRegistered && typeof chrome.scripting.registerContentScripts === "function") {
        try {
          await chrome.scripting.registerContentScripts([descriptor]);
        } catch (registerError) {
          const msg = registerError instanceof Error ? registerError.message : String(registerError);
          if (
            /duplicate script id|already registered/i.test(msg) &&
            typeof chrome.scripting.updateContentScripts === "function"
          ) {
            await chrome.scripting.updateContentScripts([descriptor]);
          } else {
            throw registerError;
          }
        }
      }
    } else if (isRegistered && typeof chrome.scripting.unregisterContentScripts === "function") {
      try {
        await chrome.scripting.unregisterContentScripts({ ids: [INLINE_SCRIPT_ID] });
      } catch (unregisterError) {
        const msg =
          unregisterError instanceof Error ? unregisterError.message : String(unregisterError);
        if (!/nonexistent script id|does not exist/i.test(msg)) {
          throw unregisterError;
        }
      }
    }
  } catch (error) {
    console.error("[masquerade] Failed to sync inline content script:", error);
  }
}

export async function injectInlineHelperIntoActiveTab(): Promise<void> {
  if (
    typeof chrome === "undefined" ||
    typeof chrome.tabs?.query !== "function" ||
    typeof chrome.scripting?.executeScript !== "function"
  ) {
    return;
  }

  try {
    let tabs = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
    if (tabs.length === 0) {
      tabs = await chrome.tabs.query({ active: true, currentWindow: true });
    }
    const tab = tabs[0];
    if (tab?.id === undefined || !tab.url) {
      return;
    }

    if (!isEligiblePageUrl(tab.url)) {
      return;
    }

    await chrome.scripting.executeScript({
      target: { tabId: tab.id, allFrames: true },
      files: ["content.js"],
    });
  } catch {
    // Best-effort injection; ignore restricted pages or missing content bundle.
  }
}

/**
 * Ensures the inline helper is injected immediately into a tab's top-level frame
 * (`frameId: 0`) and any intermediate frames. Used when a fast-loading subframe
 * delegates its overlay before the parent/top page finishes loading.
 */
export async function injectInlineHelperIntoTopFrame(
  tabId: number,
  tabUrl?: string,
): Promise<boolean> {
  if (
    typeof chrome === "undefined" ||
    typeof chrome.scripting?.executeScript !== "function"
  ) {
    return false;
  }

  if (tabUrl && !isEligiblePageUrl(tabUrl)) {
    return false;
  }

  const attempts: chrome.scripting.ScriptInjection<[], void>[] = [
    {
      target: { tabId, allFrames: true },
      files: ["content.js"],
      injectImmediately: true,
    },
    {
      target: { tabId, frameIds: [0] },
      files: ["content.js"],
      injectImmediately: true,
    },
    {
      target: { tabId, frameIds: [0] },
      files: ["content.js"],
    },
  ];

  for (const injection of attempts) {
    try {
      await chrome.scripting.executeScript(injection);
      return true;
    } catch {
      // Try next narrower/more compatible injection strategy.
    }
  }

  return false;
}
