// Safe-mode guardrails: tool-level enforcement of read-only / category blocks.
// Extracted so it can be unit-tested without a live server.

// Tools that change App Store Connect state OR the user's local project.
export const WRITE_TOOLS = new Set([
  // listing metadata
  "update_app_info_localization",
  "create_app_info_localization",
  "create_app_store_version",
  "update_app_store_version_localization",
  "create_app_store_version_localization",
  "bulk_update_version_localizations",
  // screenshots
  "create_screenshot_set",
  "upload_screenshot",
  "delete_screenshot",
  // app previews (video)
  "create_app_preview_set",
  "upload_app_preview",
  "delete_app_preview",
  "restore_app_previews",
  // reviews
  "reply_to_customer_review",
  // testflight
  "add_beta_tester",
  "add_build_to_beta_group",
  "submit_beta_review",
  // catalog / pricing
  "update_in_app_purchase",
  "set_app_price",
  "apply_ppp_prices",
  // custom product pages
  "create_custom_product_page",
  "create_custom_product_page_version",
  "create_custom_product_page_localization",
  "update_custom_product_page_localization",
  // product page optimization (A/B experiments)
  "create_ppo_experiment",
  "start_ppo_experiment",
  "stop_ppo_experiment",
  "create_experiment_treatment",
  "create_experiment_treatment_localization",
  // asset library
  "upload_asset_library_image",
  "assign_asset_placement",
  "delete_asset_placement",
  // webhooks
  "create_webhook",
  "update_webhook",
  "delete_webhook",
  "ping_webhook",
  // subscription offer codes
  "create_subscription_offer_code",
  "create_offer_code_one_time_use",
  "create_offer_code_custom",
  // in-app events
  "create_app_event",
  "create_app_event_localization",
  // provisioning
  "register_bundle_id",
  "register_device",
  "create_certificate",
  "revoke_certificate",
  "create_profile",
  "delete_profile",
  // analytics (creates a report request at Apple)
  "request_analytics_report",
  // submission / release
  "submit_for_review",
  "release_version",
  "set_phased_release",
  // submission flow: build ↔ version ↔ review
  "attach_build_to_version",
  "update_app_store_version",
  "update_build",
  "expire_build",
  "add_review_submission_item",
  "cancel_review_submission",
  "set_beta_build_notes",
  "reorder_screenshots",
  "replace_screenshots",
  "create_subscription_group",
  "create_subscription",
  "create_in_app_purchase",
  "swap_build",
  "release_pipeline",
  "bulk_upsert_localizations",
  // build & ship (modify project / upload)
  "bump_build_number",
  "upload_build",
  // CI/CD bootstrap (writes files / git / GitHub secrets)
  "bootstrap_ios_cicd",
  "set_repo_ci_secrets",
  "bootstrap_testflight",
  // snapshots
  "restore_app_metadata",
  "restore_screenshots",
  // retention messaging (StoreKit host)
  "retention_upload_message",
  "retention_delete_message",
  "retention_set_default_message",
  "retention_delete_default_message",
  "retention_set_realtime_url",
  "retention_delete_realtime_url",
]);

// High-impact categories with their own opt-out env flags.
export const CATEGORY_TOOLS = {
  RELEASE: new Set(["release_version", "set_phased_release"]),
  PRICE_CHANGES: new Set(["set_app_price", "apply_ppp_prices"]),
  REVIEW_REPLIES: new Set(["reply_to_customer_review"]),
  EXTERNAL_TESTFLIGHT: new Set(["submit_beta_review"]),
};

// The opt-out flag for each category, plus the App Store Connect resources that
// do the same thing at the API level (so no other tool can reach them).
const GATES = [
  {
    category: "RELEASE",
    flag: "APPSTORE_MCP_ALLOW_RELEASE",
    label: "releasing a version",
    resources: ["appStoreVersionReleaseRequests", "appStoreVersionPhasedReleases", "endAppAvailabilityPreOrders"],
  },
  {
    category: "PRICE_CHANGES",
    flag: "APPSTORE_MCP_ALLOW_PRICE_CHANGES",
    label: "changing prices",
    resources: ["appPriceSchedules", "appPrices", "inAppPurchasePriceSchedules", "inAppPurchasePrices", "subscriptionPrices"],
  },
  {
    category: "REVIEW_REPLIES",
    flag: "APPSTORE_MCP_ALLOW_REVIEW_REPLIES",
    label: "posting public review replies",
    resources: ["customerReviewResponses"],
  },
  {
    category: "EXTERNAL_TESTFLIGHT",
    flag: "APPSTORE_MCP_ALLOW_EXTERNAL_TESTFLIGHT",
    label: "submitting external TestFlight review",
    resources: ["betaAppReviewSubmissions"],
  },
];

const READ_ONLY_REASON =
  "Blocked: the server is in READ-ONLY mode (APPSTORE_MCP_READ_ONLY=true). Unset it to allow writes.";
const gateReason = ({ label, flag }) =>
  `Blocked: ${label} is disabled (${flag}=false). Set ${flag}=true to allow it.`;

/** Parse an env var as a boolean, with a default when unset/blank. */
export function envBool(value, dflt = false) {
  if (value === undefined || value === null || value === "") return dflt;
  return /^(1|true|yes|on)$/i.test(String(value).trim());
}

/** Is this tool call a write? raw_request / retention_request are writes unless GET. */
export function isWriteTool(name, args = {}) {
  if (name === "raw_request" || name === "retention_request") {
    const m = (args.method || "GET").toUpperCase();
    return m !== "GET";
  }
  return WRITE_TOOLS.has(name);
}

/**
 * Return a human-readable reason this tool call is blocked by the current env,
 * or null if it's allowed. `env` defaults to process.env.
 */
export function writeBlockReason(name, args = {}, env = process.env) {
  if (!isWriteTool(name, args)) return null;
  if (envBool(env.APPSTORE_MCP_READ_ONLY)) {
    return READ_ONLY_REASON;
  }
  for (const gate of GATES) {
    if (CATEGORY_TOOLS[gate.category].has(name) && envBool(env[gate.flag], true) === false) {
      return gateReason(gate);
    }
  }
  return null;
}

/** Every object nested anywhere in a JSON value, including the value itself. */
function* objectsIn(value) {
  if (!value || typeof value !== "object") return;
  yield value;
  for (const child of Object.values(value)) yield* objectsIn(child);
}

/** Path segments, percent-decoded and lowercased. */
function pathSegments(pathname) {
  return pathname.split("/").map((s) => {
    try {
      return decodeURIComponent(s).toLowerCase();
    } catch {
      return s.toLowerCase();
    }
  });
}

/**
 * Like writeBlockReason, but for the App Store Connect request actually being
 * sent. The client checks every request with this, so the switches also hold for
 * raw_request and for any tool missing from the lists above. `pathname` must come
 * from the parsed URL (dot segments already resolved).
 */
export function requestBlockReason(method, pathname, body, env = process.env) {
  if (/^(GET|HEAD)$/i.test(method || "GET")) return null;
  if (envBool(env.APPSTORE_MCP_READ_ONLY)) return READ_ONLY_REASON;

  // JSON:API names a resource in the path or as a `type` in the body (`included`
  // can create prices through another resource's endpoint), so look at both.
  const objects = [...objectsIn(body)];
  const named = new Set([
    ...pathSegments(pathname),
    ...objects.map((o) => o.type).filter((t) => typeof t === "string").map((t) => t.toLowerCase()),
  ]);
  for (const gate of GATES) {
    if (envBool(env[gate.flag], true) !== false) continue;
    if (gate.resources.some((r) => named.has(r.toLowerCase()))) return gateReason(gate);
    // Automatic or scheduled release goes live with no further call.
    if (
      gate.category === "RELEASE" &&
      named.has("appstoreversions") &&
      objects.some((o) => (o.releaseType && o.releaseType !== "MANUAL") || o.earliestReleaseDate)
    )
      return `${gateReason(gate)} Only releaseType MANUAL can be set while it is off.`;
  }
  return null;
}

/** Summarize the current write-mode for the doctor tool. */
export function writeModeSummary(env = process.env) {
  return {
    readOnly: envBool(env.APPSTORE_MCP_READ_ONLY),
    allowRelease: envBool(env.APPSTORE_MCP_ALLOW_RELEASE, true),
    allowPriceChanges: envBool(env.APPSTORE_MCP_ALLOW_PRICE_CHANGES, true),
    allowReviewReplies: envBool(env.APPSTORE_MCP_ALLOW_REVIEW_REPLIES, true),
    allowExternalTestflight: envBool(env.APPSTORE_MCP_ALLOW_EXTERNAL_TESTFLIGHT, true),
  };
}
