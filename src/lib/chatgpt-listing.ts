export const CHATGPT_GUIDE_PATH = "/chatgpt";
export const CHATGPT_INSTALL_LABEL = "Get SwordWeave in ChatGPT";

// The homepage, guide and FAB share the public listing, separate from the private preview.
const PUBLISHED_CHATGPT_LISTING_URL =
  "https://chatgpt.com/plugins/plugin_asdk_app_6b0858acd2088191b6d795b5d6a8a719";

export function getChatGptListingUrl(value: string | null | undefined): string | null {
  if (!value) return null;

  try {
    const url = new URL(value);
    if (
      url.origin === "https://chatgpt.com" &&
      /^\/plugins\/[a-z0-9_-]+\/?$/i.test(url.pathname) &&
      !url.username && !url.password && !url.search && !url.hash
    ) {
      return url.href;
    }
  } catch {
    return null;
  }

  return null;
}

export const CHATGPT_LISTING_URL = getChatGptListingUrl(PUBLISHED_CHATGPT_LISTING_URL);
