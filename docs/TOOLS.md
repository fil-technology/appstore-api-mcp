# Tool reference

Every tool the server exposes, with parameters and return shape. You normally
don't call these by hand — you ask the model in plain language and it picks the
right ones. This is for when you want the exact contract.

All tools return JSON (pretty-printed text). IDs are App Store Connect resource
ids (strings). Required params are marked **(required)**.

---

## Apps

### `list_apps`
List all apps in the account.
- `limit` — max apps (default 100)
- `filterBundleId` — exact bundle id filter
- **Returns:** array of `{ id, name, bundleId, sku, primaryLocale, ... }`

### `get_app`
Get one app's details.
- `appId` **(required)**

---

## App info — name, subtitle, privacy policy

These live on `appInfo` records, separate from version-specific copy.

### `list_app_infos`
List the appInfo records for an app. Usually one is editable.
- `appId` **(required)**

### `list_app_info_localizations`
List per-locale name/subtitle/privacy for an appInfo.
- `appInfoId` **(required)**
- **Returns:** array of `{ id, locale, name, subtitle, privacyPolicyUrl, privacyPolicyText }`

### `update_app_info_localization`
Update name/subtitle/privacy for one locale. Only pass fields you want to change.
- `localizationId` **(required)** — an appInfoLocalization id
- `name` — app name (max 30 chars)
- `subtitle` — subtitle (max 30 chars)
- `privacyPolicyUrl`
- `privacyPolicyText`
- `dryRun` — if true, **write nothing**; return a diff + length/limit checks (see [Dry-run mode](#dry-run-mode))

### `create_app_info_localization`
Add a brand-new locale's name/subtitle/privacy.
- `appInfoId` **(required)**
- `locale` **(required)** — e.g. `fr-FR`, `de-DE`
- `name`, `subtitle`, `privacyPolicyUrl`, `privacyPolicyText`

---

## Versions

### `list_app_store_versions`
List versions and states for an app.
- `appId` **(required)**
- `filterState` — e.g. `PREPARE_FOR_SUBMISSION`, `READY_FOR_SALE`
- `filterPlatform` — `IOS`, `MAC_OS`, `TV_OS`, `VISION_OS`

### `create_app_store_version`
Create a new version to prepare for submission.
- `appId` **(required)**
- `versionString` **(required)** — e.g. `1.3.0`
- `platform` — default `IOS`

---

## Version localizations — description, keywords, what's-new

### `list_app_store_version_localizations`
List per-locale listing copy for a version.
- `versionId` **(required)**
- **Returns:** array of `{ id, locale, description, keywords, promotionalText, whatsNew, marketingUrl, supportUrl }`

### `get_app_store_version_localization`
Read one locale's listing copy.
- `localizationId` **(required)**

### `update_app_store_version_localization`
Update keywords/description/etc. for one locale. Only pass fields to change.
- `localizationId` **(required)**
- `keywords` — comma-separated, **max 100 chars total** (e.g. `todo,tasks,planner`)
- `description` — max 4000 chars
- `promotionalText` — max 170 chars (editable without a new version)
- `whatsNew` — release notes, max 4000 chars
- `marketingUrl`
- `supportUrl`
- `dryRun` — if true, **write nothing**; return a diff + length/limit checks (see [Dry-run mode](#dry-run-mode))

### `create_app_store_version_localization`
Add a new locale to a version.
- `versionId` **(required)**
- `locale` **(required)**
- `description`, `keywords`, `promotionalText`, `whatsNew`, `marketingUrl`, `supportUrl`

---

## Screenshots

Screenshots are organized into **sets**, one per device display type, attached to
a version localization.

Common `displayType` values: `APP_IPHONE_67`, `APP_IPHONE_65`, `APP_IPHONE_61`,
`APP_IPHONE_55`, `APP_IPAD_PRO_129`, `APP_IPAD_PRO_3GEN_11`.

### `list_screenshot_sets`
- `localizationId` **(required)** — an appStoreVersionLocalization id

### `create_screenshot_set`
- `localizationId` **(required)**
- `displayType` **(required)**

### `list_screenshots`
- `screenshotSetId` **(required)**

### `get_screenshot`
Fetch the actual screenshot **image** (not just metadata) and return it as an
image the agent can see — review/compare what's currently live.
- `screenshotId` **(required)**
- `maxWidth` — downscale width in px for a lighter preview (default `750`; `0` = full size)
- **Returns:** an `image/png` content block + a caption with the file name and original dimensions.

### `upload_screenshot`
Upload an image into a set. Handles reserve → upload bytes → commit (with checksum).
- `screenshotSetId` **(required)**
- `filePath` **(required)** — absolute path to a PNG/JPEG matching the device's exact dimensions
- `fileName` — optional override for the stored name

### `delete_screenshot`
- `screenshotId` **(required)**

---

## Fleet audit

### audit_apps
Read-only health check across **all** your apps (or a subset). For each app it
inspects the editable App Store version and app info, then flags listing/ASO
issues. Writes nothing.

- `appIds` — array of app ids to limit the audit to (default: all apps)
- `limit` — audit at most this many apps (default: all)
- `checkScreenshots` — also flag the primary locale when it has no screenshots
  (slower; extra API calls). Default `false`.
- `keywordUseThreshold` — flag the keyword field as under-used below this many
  chars (default `70` of 100).

**Issue codes** (each finding has `severity` of `error` / `warning` / `info` / `opportunity`):

| code | meaning |
| --- | --- |
| `missing_subtitle` | No subtitle (wasted free ASO keywords) |
| `missing_keywords` | Keyword field empty |
| `keywords_underused` | Keyword field uses < threshold of 100 chars |
| `missing_description` | No description |
| `missing_promotional_text` | No promotional text |
| `missing_whats_new` | No release notes |
| `single_locale` | Listing in only one locale |
| `missing_screenshots` | No screenshots (only when `checkScreenshots: true`) |
| `no_editable_version` | No version in an editable state right now |
| `audit_failed` | The app could not be fully read (details in the message) |

**Returns**
```jsonc
{
  "summary": {
    "appsAudited": 62,
    "appsWithNoIssues": 11,
    "appsWithIssues": 51,
    "issuesByType": { "missing_subtitle": 8, "keywords_underused": 14, ... },
    "screenshotsChecked": false
  },
  "findings": [
    { "appId": "…", "name": "…", "bundleId": "…", "primaryLocale": "en-US",
      "issueCount": 6, "issues": [ { "severity": "warning", "code": "missing_keywords", "message": "…" } ] }
  ]  // sorted by issueCount, worst first
}
```

---

## Dry-run mode

The `update_app_store_version_localization` and `update_app_info_localization`
tools accept `dryRun: true`. Instead of writing, the tool reads the current
values, computes a diff, validates lengths against Apple's limits, and returns:

```jsonc
{
  "dryRun": true,
  "id": "…",
  "changes": [
    { "field": "keywords", "from": "old,kw", "to": "new,kw",
      "changed": true, "newLength": 6, "limit": 100, "exceedsLimit": false }
  ],
  "warnings": [ "'keywords' is 111 chars — exceeds Apple's limit of 100." ],
  "note": "No changes were written. Re-run without dryRun to apply."
}
```

Re-run the same call **without** `dryRun` to apply. On a real write, any
length warnings are attached to the response under `_warnings`.

---

## Analytics, sales, subscriptions & finance

> **Permissions:** these tools require an API key with the **Admin, Finance, or
> Sales** role. An **App Manager** key returns `403`. Sales/finance also need a
> **Vendor Number** (App Store Connect → Payments and Financial Reports; 8–9
> digits) — pass `vendorNumber` or set the `ASC_VENDOR_NUMBER` env var.
> Full setup walkthrough: **[ANALYTICS.md](ANALYTICS.md)**.

All report tools return `{ reportType, columns, rowCount, returned, truncated, rows }`
with `rows` capped at `limit` (default 200).

### get_sales_report
Units/downloads, proceeds, and subscription data from Sales & Trends.
- `reportDate` **(required)** — `YYYY-MM-DD` (daily/weekly), `YYYY-MM` (monthly), `YYYY` (yearly)
- `vendorNumber` — or `ASC_VENDOR_NUMBER`
- `frequency` — `DAILY` (default), `WEEKLY`, `MONTHLY`, `YEARLY`
- `reportType` — `SALES` (default), `SUBSCRIPTION`, `SUBSCRIBER`, `SUBSCRIPTION_EVENT`, `INSTALLS`, …
- `reportSubType` — `SUMMARY` (default) or `DETAILED`
- `version` — report-version override (e.g. `1_1` for SALES, `1_4` for subscriptions)
- `limit` — max rows (default 200)

### get_subscription_report
Convenience wrapper for subscription analytics (DAILY only).
- `reportDate` **(required)** — `YYYY-MM-DD`
- `kind` — `ACTIVE` (default, active-subscriber snapshot), `EVENTS` (subscribe/cancel/renew/retention), `SUBSCRIBERS` (per-subscriber detail)
- `vendorNumber`, `limit`

### get_finance_report
Proceeds/earnings by region.
- `reportDate` **(required)** — fiscal month `YYYY-MM`
- `regionCode` — `ZZ` (default, consolidated), `US`, `EU`, `JP`, …
- `vendorNumber`, `limit`

### request_analytics_report
Start an Analytics report request for an app (downloads, sessions, active
devices, App Store engagement). **Async** — generation can take minutes to hours.
- `appId` **(required)**
- `accessType` — `ONE_TIME_SNAPSHOT` (default) or `ONGOING`

### list_analytics_reports
- `requestId` **(required)** — from `request_analytics_report`
- `category` — `APP_USAGE`, `APP_STORE_ENGAGEMENT`, `COMMERCE`, `FRAMEWORK_USAGE`, `PERFORMANCE`

### list_analytics_report_instances
- `reportId` **(required)**
- `granularity` — `DAILY`, `WEEKLY`, `MONTHLY`
- `processingDate` — `YYYY-MM-DD`

### get_analytics_report_data
Download + decompress + parse an instance's segments into rows.
- `instanceId` **(required)**
- `limit` — max rows (default 200)

**Typical analytics flow:** `request_analytics_report` → (wait) →
`list_analytics_reports` → `list_analytics_report_instances` →
`get_analytics_report_data`.

---

## Customer reviews

### list_customer_reviews
- `appId` **(required)**
- `rating` — filter to a star rating 1–5
- `territory` — 3-letter code, e.g. `USA`, `GBR`
- `sort` — `-createdDate` (default), `createdDate`, `rating`, `-rating`
- `limit` — max reviews (default 50)
- **Returns:** reviews with `rating`, `title`, `body`, `reviewerNickname`, `createdDate`, `territory`, and `hasResponse`.

### reply_to_customer_review
Posts a **public** reply (confirm the text with the user first).
- `reviewId` **(required)**
- `responseBody` **(required)** — max ~5970 chars

## TestFlight

### list_builds
- `appId` **(required)**, `limit` (default 25) — newest first: `version`, `processingState`, upload/expiration dates, min OS.

### list_beta_groups
- `appId` **(required)** — group `name`, internal/external, public-link status.

### list_beta_testers
- `appId` **or** `betaGroupId` **(one required)**, `limit` (default 100).

### add_beta_tester
Invites a tester by email (emails a real person — confirm first).
- `betaGroupId` **(required)**, `email` **(required)**, `firstName`, `lastName`

## Catalog, pricing & availability

### list_in_app_purchases
- `appId` **(required)** — `name`, `productId`, type, `state`.

### get_app_price_schedule
- `appId` **(required)** — base territory + manual price points (raw schedule for inspection).

### list_available_territories
- `appId` **(required)**, `limit` (default 200) — `{ count, territories: [{ territory, available, releaseDate }] }`.

### get_age_rating
- `appId` **(required)** — the app's age-rating declaration (content descriptors).

## Submission, release & fleet status

### apps_review_status
Fleet review-status board across all (or selected) apps. Read-only.
- `appIds` — limit to these apps; `platform`; `limit`
- **Returns:** `{ summary: { apps, byState }, apps: [{ name, version, state, platform }] }`

### submit_for_review
Submits a version to Apple review (create submission → add version → submit).
Runs `diagnose_submission` **and** `preflight_review` first and refuses to submit
if either finds a blocker. **Sends the app to review — confirm first.**
- `appId` **(required)**, `versionId` **(required)**, `platform` (default IOS)
- `skipPreflight` — bypass the guideline review (the 409 diagnosis still runs)
- `projectRoot` — also scan the local source during preflight

### release_version
Release an approved version waiting for manual release (PENDING_DEVELOPER_RELEASE).
**Makes it live — confirm first.**
- `versionId` **(required)**

### set_phased_release
Control a version's 7-day gradual rollout.
- `versionId` **(required)**, `state` **(required)** — `ACTIVE`, `PAUSE`, `COMPLETE`

### update_in_app_purchase
- `inAppPurchaseId` **(required)**, `name`, `reviewNote`

## Bulk localization

### bulk_update_version_localizations
Update listing copy across many locales in one call (creates missing locales).
The agent does the translating; this writes them.
- `versionId` **(required)**
- `locales` **(required)** — array of `{ locale, description?, keywords?, promotionalText?, whatsNew?, marketingUrl?, supportUrl? }`
- `dryRun` — preview every create/update without writing

## Pricing

### list_app_price_points
- `appId` **(required)**, `territory` **(required)** — each point has `customerPrice`, proceeds, and the `id` for `set_app_price`.

### set_app_price
Creates a new price schedule from a price point. **Changes live pricing — confirm first.**
- `appId` **(required)**, `baseTerritory` **(required)**, `pricePointId` **(required)**, `startDate` (YYYY-MM-DD, optional)

## PPP regional pricing (IAP & subscriptions)

Bulk-set **in-app purchase / subscription** prices across ~174 territories from a
US base price, scaled by purchasing-power-parity (PPP). Distinct from
`set_app_price` (which sets the paid-*app* price). The target price is scaled in
each territory's **local currency** (via Apple's equalizations) and snapped to a
real price-point on that territory's grid — not a dollar figure equalized to a
coarse subset. Ported from the MIT-licensed
[appstore-ppp-prices](https://github.com/duceum/appstore-ppp-pricing-agent-skill).

> **Always `preview_ppp_prices` → show the user the table → `apply_ppp_prices`.**
> Prices are customer-facing across ~174 territories and **cannot be undone.**

Coefficients come from an embedded 175-country table (tiers: `premium`,
`high_income`, `upper_middle`, `lower_middle`, `emerging`; USA is always the 1.00
base). There is **no server-side LLM** — reason about the app's elasticity (games =
high → discount poorer markets more; AI/productivity = low → discount less) and
pass per-tier overrides. Floors: 0.99 (premium/high_income), 0.49 (others), with
ratio preservation across multiple products.

### list_purchasable_products
Every IAP + subscription with its current US price, tagged `IAP`/`SUB`.
- `appId` **(required)** — use the returned `productId` with the tools below.

### preview_ppp_prices
Dry run (read-only): the full per-territory price table without writing.
- `appId`, `productId` **(required)**
- `usPrice` (override the US base), `coefficients` (per-tier overrides, each 0.1–2.0),
  `exclude` (territory codes, e.g. `["RUS","BLR"]`)

### apply_ppp_prices
Applies the prices. **Irreversible.** Requires `confirm:true`; blocked in read-only
mode and when `APPSTORE_MCP_ALLOW_PRICE_CHANGES=false`.
- `appId`, `productId`, `confirm:true` **(required)**
- `usPrice`, `coefficients`, `exclude` (same as preview)
- `preserveCurrentPrice` (subscriptions; default **true** — existing subscribers keep
  their price), `startDate` (subscriptions; `YYYY-MM-DD`, default 2 days out)
- IAPs are set in one atomic request; subscriptions per-territory (pending price
  changes are cleared first).

## Product Page Optimization

### list_app_store_version_experiments
- `appId` **(required)** — A/B tests with name, state, traffic proportion, start/end (legacy v1 list).

## Marketing & growth

Recent App Store features — Custom Product Pages, Product Page Optimization (A/B),
Asset Library, Webhooks, subscription offer codes, In-App Events, Game Center challenges.

### Custom Product Pages
Alternate product pages (own screenshots/text, each with a unique marketing URL).
- `list_custom_product_pages(appId)`, `get_custom_product_page(id)`, `create_custom_product_page(appId, name)`
- `list_custom_product_page_versions(customProductPageId)`, `create_custom_product_page_version(customProductPageId, deepLink?)`
- `list_custom_product_page_localizations(versionId)`, `create_custom_product_page_localization(versionId, locale, promotionalText?)`, `update_custom_product_page_localization(localizationId, promotionalText)`
- Screenshots: `create_screenshot_set(customProductPageLocalizationId, displayType)` → `upload_screenshot`.

### Product Page Optimization (A/B, v2)
- `list_ppo_experiments(versionId)`, `get_ppo_experiment(id)`, `create_ppo_experiment(appId, name, trafficProportion, platform?)`
- `start_ppo_experiment(id)` / `stop_ppo_experiment(id)` (start/stop via a `started` flag; stop preserves results)
- `list_experiment_treatments(experimentId)`, `create_experiment_treatment(experimentId, name, appIconName?)`, `create_experiment_treatment_localization(treatmentId, locale)`
- Screenshots: `create_screenshot_set(treatmentLocalizationId, displayType)`.
- ⚠️ **Results (conversion %, confidence) are not in the API** — view them in the App Store Connect web UI.

### Asset Library
Upload media once, reuse across product pages / events / treatments.
- `get_asset_library(appId)`, `list_asset_library_images(appId, category?)`, `list_asset_library_videos(appId)`
- `upload_asset_library_image(appId, filePath, category?, referenceName?)` — category `CREATIVE_ASSETS` or `APP_SCREENSHOTS_AND_PREVIEWS`
- `assign_asset_placement({imageId|videoId}, <one destination localization id>, placementType?)`, `delete_asset_placement(placementId)`

### Webhooks
Event callbacks instead of polling (≤10 per app).
- `list_webhooks(appId)`, `get_webhook(id)`, `create_webhook(appId, name, url, eventTypes[], secret, enabled?)`, `update_webhook(id, …)`, `delete_webhook(id)`
- `list_webhook_deliveries(id)`, `ping_webhook(id)`
- Common `eventTypes`: `APP_STORE_VERSION_APP_VERSION_STATE_UPDATED`, `BUILD_UPLOAD_STATE_UPDATED`, `BUILD_BETA_DETAIL_EXTERNAL_BUILD_STATE_UPDATED`, `BETA_FEEDBACK_CRASH_SUBMISSION_CREATED`, `BETA_FEEDBACK_SCREENSHOT_SUBMISSION_CREATED`.

### Subscription offer codes (promo-code replacement)
- `list_subscription_offer_codes(subscriptionId)`, `create_subscription_offer_code(subscriptionId, name, offerMode, duration, numberOfPeriods, customerEligibilities[], offerEligibility, prices[])`
- `create_offer_code_one_time_use(offerCodeId, numberOfCodes, expirationDate, environment?)`, `create_offer_code_custom(offerCodeId, customCode, numberOfCodes, expirationDate?)`, `list_offer_code_codes(offerCodeId, kind?)`

### In-App Events
- `list_app_events(appId, eventState?)`, `get_app_event(id)`, `create_app_event(appId, referenceName, …)`, `create_app_event_localization(eventId, locale, …)`

### Game Center challenges (read)
- `list_game_center_challenges(appId)`, `get_game_center_challenge(id)`

## Code-signing health

### signing_health
Lists certificates and provisioning profiles, flagging expired/expiring (within
`withinDays`, default 30) and INVALID profiles. Read-only.
- `withinDays` — threshold in days
- **Returns:** `{ summary, certIssues, profileIssues }` (each with `daysLeft`).

## Provisioning & code signing

### list_bundle_ids
- `filterIdentifier`, `limit` (default 200)

### register_bundle_id
- `identifier` **(required)**, `name` **(required)**, `platform` (IOS/MAC_OS/UNIVERSAL)

### list_devices / register_device
- register: `name` **(required)**, `udid` **(required)**, `platform` (IOS/MAC_OS)

### list_certificates / create_certificate / revoke_certificate
- `create_certificate` needs a CSR you generate yourself (`csrContent` PEM) + `certificateType` (e.g. IOS_DISTRIBUTION).
- `revoke_certificate` — `certificateId`.

### list_profiles / create_profile / download_profile / delete_profile
- `create_profile` — `name`, `profileType` (IOS_APP_DEVELOPMENT/IOS_APP_STORE/IOS_APP_ADHOC), `bundleId` (resource id), `certificateIds[]`, `deviceIds[]` (dev/ad-hoc).
- `download_profile` — returns base64 `.mobileprovision` in `profileContent`.

## Game Center

### list_game_center_leaderboards / list_game_center_achievements
- `appId` **(required)** — requires Game Center enabled on the app.

## Diagnostics & snapshots

### doctor
No args. Read-only setup check: Node version, credentials, whether the API key
works, report-role capability, Vendor Number, Mac build tools, and the active
safe-mode write settings. Run this first when something isn't working.

### snapshot_app_metadata
Save a timestamped JSON snapshot of an app's editable **text** metadata (name,
subtitle, privacy, description, keywords, promo, what's-new, URLs, per locale).
- `appId` **(required)**, `label` (optional)
- `includeScreenshots` — also **download the screenshot images** to a local
  folder so deleted screenshots can be restored. Slower/larger; for apps with
  many locales it can take a while.
- Returns the snapshot file path (+ `assetsDir` when images were saved).

### diff_app_metadata_snapshot
- `appId` **(required)**, `snapshotFile` **(required)** — current vs snapshot diff.

### restore_app_metadata
Restore **text** metadata from a snapshot (writes to the listing draft). `dryRun` to preview.
- `appId` **(required)**, `snapshotFile` **(required)**, `dryRun`

### restore_screenshots
Re-upload screenshots from a snapshot that was taken with `includeScreenshots:true`
— e.g. after some were deleted. Finds/creates each set and uploads the saved images.
- `appId` **(required)**, `snapshotFile` **(required)**
- `replace` — delete the set's current screenshots first (true restore)
- `dryRun` — preview what would be uploaded

### restore_app_previews
Re-upload app preview **videos** from a snapshot taken with `includePreviews:true`.
- `appId` **(required)**, `snapshotFile` **(required)**, `replace`, `dryRun`

> **Auto-snapshot:** set `APPSTORE_MCP_AUTO_SNAPSHOT=true` and the server saves a
> text-metadata snapshot of an app before the **first** listing edit of the session
> — a built-in safety net so you can always revert. (Screenshots/previews still
> need `includeScreenshots` / `includePreviews` to be restorable.)

## App previews (video)

### list_app_preview_sets / list_app_previews / get_app_preview
- sets: `localizationId`; previews: `previewSetId`; one preview: `previewId` (includes `videoUrl` when available).

### create_app_preview_set
- `localizationId` **(required)**, `previewType` **(required)** (e.g. IPHONE_67).

### upload_app_preview
- `previewSetId` **(required)**, `filePath` **(required)** (.mp4/.mov), `fileName`, `previewFrameTimeCode` (e.g. `00:00:05:00`).

### delete_app_preview
- `previewId` **(required)**.

## Safe mode (guardrails)

Set these env vars to enforce limits at the **server** (blocked calls return a
clear error):

| Variable | Effect |
| --- | --- |
| `APPSTORE_MCP_READ_ONLY=true` | block all writes |
| `APPSTORE_MCP_ALLOW_RELEASE=false` | block `release_version` / `set_phased_release`, and setting a version to release automatically |
| `APPSTORE_MCP_ALLOW_PRICE_CHANGES=false` | block `set_app_price` / `apply_ppp_prices` |
| `APPSTORE_MCP_ALLOW_REVIEW_REPLIES=false` | block public review replies |
| `APPSTORE_MCP_ALLOW_EXTERNAL_TESTFLIGHT=false` | block `submit_beta_review` |
| `APPSTORE_MCP_ALLOWED_REPOS=owner/name,…` | set the only GitHub repos that may receive the CI secrets (default: the local clone's `origin`) |

The switches are checked on every App Store Connect request, so they also apply to
`raw_request`.

## Recipes & aggregators (read-only)

### release_readiness_check
- `appId` **(required)** — returns `{ app, ready, verdict, summary, checks[] }` (each check has `area`, `status` pass/warn/fail/info, `detail`).

### aso_opportunity_report
- `appIds` (default all), `limit` — ranked `{ app, issue, fix, effort }` wins.

### portfolio_growth_report
- `reportDate` **(required)**, `frequency` (DAILY default) — units sold per app from a Sales report. Needs a Vendor Number + report-capable key.

## TestFlight actions

### add_build_to_beta_group
- `betaGroupId` **(required)**, `buildId` **(required)** — makes the build available to that group's testers.

### submit_beta_review
- `buildId` **(required)** — submit for TestFlight external beta review.

> See **[RECIPES.md](RECIPES.md)** for copy-paste prompts that chain these into
> workflows (prepare-version, release-train-with-gates, review→notes, portfolio audit).

## Submission flow (build ↔ version ↔ review)

The steps a real submission needs beyond `submit_for_review` — attaching a build,
fixing the silent blockers behind Apple's opaque `409`, and swapping a build that's
already in review.

### Build & version
- `attach_build_to_version` — `versionId` + (`buildId` or `buildNumber`+`appId`). The mandatory pre-submit link.
- `get_app_store_version(versionId)` — state, releaseType, `usesIdfa`, and the **attached build** (or null).
- `update_app_store_version(versionId, …)` — `usesIdfa`, `releaseType`, `earliestReleaseDate`, `versionString`, `downloadable`.
- `update_build` — `usesNonExemptEncryption` (export compliance, **per-build, doesn't carry over**), `expired`. By `buildId` or `buildNumber`+`appId`.
- `expire_build`, `get_build`, `next_build_number(appId)`.
- `wait_for_build_processing(appId, buildNumber, timeoutSeconds?)` — polls to VALID/INVALID/FAILED.

### Review submissions
- `list_review_submissions(appId, state?)`, `get_review_submission(id)`.
- `add_review_submission_item(reviewSubmissionId, versionId)`.
- `cancel_review_submission` — by `submissionId` or `appId` (current in-flight); optional `waitSeconds`. Surfaces Apple's refusal on empty/non-cancellable submissions.
- `get_app_store_review_detail(versionId)` — contact info, demo account, notes.

### TestFlight
- `get_beta_review_status` (build's `betaReviewState`), `set_beta_build_notes(whatsNew, locale?)` ("What to Test", upsert).

### Screenshots
- `find_incomplete_screenshots(versionId)` — assets whose `assetDeliveryState != COMPLETE` (silent submit blockers).
- `reorder_screenshots(screenshotSetId, orderedIds)` — new uploads append last, so re-order after re-upload.
- `replace_screenshots(screenshotSetId, filePaths[])` — delete all + upload in order, one call.

### Subscriptions
- `list_subscription_groups(appId)`, `list_subscriptions(groupId)`.
- `list_subscription_offers(subscriptionId)` — **flags overlapping offer date ranges** (the sandbox `countMismatch` cause).
- `create_subscription_group`, `create_subscription`, `create_in_app_purchase`. (First-time products still need ticking for review on the version page — the API can't submit them.)

### Diagnostics & orchestrators
- `diagnose_submission(appId, versionId)` — read-only: the exact blockers behind submit's 409.
- `preflight_review(appId?, versionId?, projectRoot?, only?)` — read-only guideline/metadata review (see below).
- `swap_build(appId, versionId, buildNumber|buildId)` — wait for processing → cancel in-flight review → attach.
- `release_pipeline(appId, versionId, buildNumber?, submit?, skipPreflight?, projectRoot?)` — attach → diagnose → **preflight** → (if clean and `submit:true`) submit.
- `bulk_upsert_localizations(versionId, { locale: {…} })` — version + app-info fields across all locales, creates missing ones; `dryRun` supported.
- `list_app_territories(appId)` — compact availability summary.

## Preflight — App Store guideline review

A pre-submission review that checks an app against common **App Store Review
Guidelines** and **App Store Connect** requirements, citing the Apple rule for
each finding. Inspired by (and partly ported from) the MIT-licensed
[app-store-preflight](https://github.com/ilan-uzan/app-store-preflight) project.

### `preflight_review`
Read-only; writes nothing.
- `appId`, `versionId` — the version to review (runs the App Store Connect checks).
- `projectRoot` — absolute path to the app's local source tree (Xcode / React
  Native / Flutter). When given, the code is scanned too; when omitted, only the
  App Store Connect checks run. The path must be on the machine the server runs on.
- `only` — array of substrings; keep only findings whose id or guideline ref matches
  (e.g. `["privacy", "5.1.1", "purpose-string"]`).
- **Returns:** `{ status, ready, summary, blocking, findings, meta }`. Each finding has
  `{ id, verdict, ref, url, title, detail, evidence?, fix? }`.

**Verdicts:** `PASS` · `FAIL` (blocks `submit_for_review`) · `WARN` · `MANUAL`
(only the developer can confirm) · `ASC` · `NA`.

**What it checks**

- *Local source (needs `projectRoot`):* purpose strings for permission APIs
  (camera, mic, location, contacts, calendar, HealthKit, …); required-reason APIs
  declared in a privacy manifest; SDKs that need a manifest; App Tracking
  Transparency; account creation without in-app account deletion; Sign in with
  Apple; deprecated `UIWebView`; private-API hints; placeholder content; insecure
  HTTP; external payment SDKs; Restore Purchases; export-compliance key.
- *App Store Connect (needs `appId` + `versionId`):* privacy-policy URL,
  description and support URL per locale, screenshots per locale, media still
  processing, age rating, build attached & VALID, per-build export compliance,
  IDFA declaration, and a review demo account / notes when the app has a login.

`submit_for_review` and `release_pipeline` run this automatically and **refuse to
submit when any finding is FAIL** — pass `skipPreflight:true` to bypass the
guideline review (the opaque-409 diagnosis still runs).

## Build & ship (macOS + Xcode)

These run local Xcode tooling, so they only work on a Mac with Xcode installed.
Each returns clear install guidance if a tool is missing.

### bump_build_number
- `projectDir` **(required)** — folder containing the `.xcodeproj`
- `setTo` — exact build number (omit to increment by 1). Uses `agvtool`.

### archive_app
Archive + export a signed `.ipa` for App Store upload (`xcodebuild`). **Can take
several minutes** — your MCP client may need a longer tool timeout.
- `project` **or** `workspace` **(one required)** — absolute path
- `scheme` **(required)**, `configuration` (default Release)
- `exportMethod` (default `app-store-connect`), `teamId`, `outputDir`
- **Returns:** `{ ipaPath, archivePath, exportPath }`

### upload_build
Upload an `.ipa` via `xcrun altool --upload-app`, using your App Store Connect
API key (`ASC_KEY_ID` / `ASC_ISSUER_ID`). The `.p8` is auto-placed where altool
looks (`~/.appstoreconnect/private_keys/`). After processing, the build appears
in `list_builds` and can be submitted with `submit_for_review`.
- `ipaPath` **(required)**, `platform` (default `ios`), `apiKey`, `apiIssuer`

---

## iOS CI/CD → TestFlight bootstrap

Turn a new iOS app into a fastlane + GitHub Actions → TestFlight pipeline in one
call. Signing is Xcode automatic ("cloud") signing via `-allowProvisioningUpdates`
— no `match` repo. The GitHub side shells out to the `gh` CLI (install + `gh auth
login` required; reuses your existing auth, no extra token). The App Store Connect
API key lives only in this server's environment and is exposed only through these
high-level actions — never as an argument, never in output.

> Create the App Store Connect API key **once at the TEAM level** (App Store
> Connect → Users and Access → Integrations) so the same three secret values work
> for every app/repo.

### ensure_asc_app
Find the App Store Connect app record for a bundle id. **Find-only:** the public
API cannot create app records (there is no `POST /apps`), so `created` is always
`false`. If missing, returns `found:false` plus guidance (register the bundle id,
create the record once in the web UI).
- `bundleId` **(required)**, `name`, `sku`, `platform`, `primaryLocale`
- **Returns:** `{ app_id, created, found, bundleId, name }`

### bootstrap_ios_cicd
Scaffold the 7 pipeline files (`Gemfile`, `fastlane/{Appfile,Fastfile,.gitignore,
SETUP.md}`, `.github/workflows/{ios-ci.yml,ios-testflight.yml}`). Auto-detects
`appDir`/`bundleId`/`teamId`/`scheme`/`target` from the repo's `.xcodeproj`.
- `repoDir` (local clone, default `.`), `repo` (`owner/name` for the PR), `owner`
- overrides: `appDir`, `bundleId`, `teamId`, `scheme`, `target`
- `mode`: `pr` (default — branch + push + open PR), `branch`, `commit`, `files`
- `branch`, `baseBranch`, `dryRun` (preview detected values + rendered files)

### set_repo_ci_secrets
Push `ASC_KEY_ID`, `ASC_ISSUER_ID`, `ASC_KEY_P8` (base64) to the repo's Actions
secrets via `gh secret set` (values piped over stdin; `gh` does the libsodium
sealed-box encryption). Key material is read from this server's env, never echoed.
- `repo` (`owner/name`), `owner`, `repoDir` (derive `owner/name` from `origin`)
- The repo must be the `origin` of the clone in `repoDir`, or be listed in
  `APPSTORE_MCP_ALLOWED_REPOS`. Hosts and URLs in `repo`/`owner` are refused.

### bootstrap_testflight
One-call orchestrator: `ensure_asc_app` → `bootstrap_ios_cicd` → `set_repo_ci_secrets`.
If the app record doesn't exist yet, it still scaffolds + sets secrets and tells
you to create the record in the web UI. Same options as `bootstrap_ios_cicd`.

---

## Retention Messaging (subscription cancellation flow)

Messages/offers shown when a subscriber moves to cancel. ⚠️ **This is a separate,
access-gated API** on `api.storekit.apple.com` (not the App Store Connect host).
It needs the **Retention Messaging API entitlement** (apply at
[developer.apple.com/contact/request/retention-messaging-api](https://developer.apple.com/contact/request/retention-messaging-api))
and typically an **In-App Purchase key** (`RETENTION_*` env; otherwise the `ASC_*`
key is reused). Every call takes the app's **`bundleId`**. Without access, Apple
returns `404`. The real-time per-subscriber callback is **your own server**, not a tool here.

- `retention_doctor(bundleId?)` — **start here**: checks key config and probes whether your account has access.
- `retention_upload_message(bundleId, header, body, bulletPoints?, image?, …)` — create a message (header ≤66, body ≤144, ≤5 bullets ≤66; PENDING until App Review).
- `retention_list_messages(bundleId)`, `retention_delete_message(bundleId, messageId)`
- `retention_set_default_message(bundleId, productId, locale, messageId)` — "assign" a default per product+locale; `retention_get_default_message`, `retention_delete_default_message`
- `retention_set_realtime_url(bundleId, url)` — register your real-time endpoint (prod needs Apple's performance test first); `retention_get_realtime_url`, `retention_delete_realtime_url`
- `retention_request(bundleId, method, path, body?)` — escape hatch for any `/inApps/v1/messaging/*` endpoint (image upload, performance test, etc.)

All retention tools take an optional `sandbox: true` to use `api.storekit-sandbox.apple.com`.

---

## Rate limits

App Store Connect allows ~3,500 requests/hour and returns `429` when exceeded.
The client handles this automatically: on `429`/`503` it waits (honoring
`Retry-After` when present, else exponential backoff up to ~16 s) and retries up
to 4 times. The latest `x-rate-limit` header is kept on the client for visibility.
See <https://developer.apple.com/documentation/appstoreconnectapi/identifying-rate-limits>.

---

## Raw API access

### `raw_request`
Call any App Store Connect endpoint not covered above — previews, pricing,
availability, TestFlight, in-app purchases, subscriptions, customer reviews,
analytics, sales & finance reports, etc.

- `method` **(required)** — `GET` | `POST` | `PATCH` | `DELETE`
- `path` **(required)** — relative (e.g. `/apps` or `/appStoreVersions/{id}`; `/v1`
  is prepended automatically) or a full `https://api.appstoreconnect.apple.com/…` URL (e.g. a paging `next`
  link). Any other host is refused.
- `query` — flat object of query params
- `body` — JSON request body for POST/PATCH

**Examples**
```jsonc
// Read customer reviews
{ "method": "GET", "path": "/apps/123456/customerReviews", "query": { "limit": 50 } }

// Reply to a review
{ "method": "POST", "path": "/customerReviewResponses",
  "body": { "data": { "type": "customerReviewResponses",
    "attributes": { "responseBody": "Thanks for the feedback!" },
    "relationships": { "review": { "data": { "type": "customerReviews", "id": "REVIEW_ID" } } } } } }
```

Reference: <https://developer.apple.com/documentation/appstoreconnectapi>

---

## Notes on editability

- Listing copy (description, keywords, name, subtitle, what's-new) only **saves on a
  version in an editable state** such as `PREPARE_FOR_SUBMISSION`. Promotional text
  is the exception — it can be updated on a live version.
- Edits change the **draft**. Changes go public only after you submit and Apple approves.
- The API paginates; list tools auto-follow pages (up to a safety cap). For very
  large accounts use `raw_request` with explicit `limit`/cursor if needed.
