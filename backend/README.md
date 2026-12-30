# Stage 7 API and data

Use /api as the prefix. Send JSON with the configured Origin and retain cookies. Responses contain data, or error with code, message and requestId. Empty responses use 204. Lists accept page and limit (1–100) and return meta.hasMore. IDs are 24 hexadecimal characters. Store prices as integer INR paise.

## Access

- POST /auth/register takes name, email, password (8 characters minimum, 72 bytes maximum), maxBudgetPaise (whole rupees in paise) and optional keepHistory. POST /auth/login takes email and password. Both sign in. Passwords use bcrypt. Roles are excluded from user input.
- GET /auth/session returns null to a guest. GET /auth/me requires a session. POST /auth/refresh rotates the refresh cookie. POST /auth/logout revokes the session. Access JWTs last 15 minutes. Session records contain a refresh digest and expire after seven days.
- GET, PUT or DELETE /users/profile reads, edits or deletes the account. PUT /users/budget accepts maxBudgetPaise. Deletion removes the user, sessions, history and feedback in one transaction. Admin audit entries retain actor IDs and operation metadata.
- GET /users/saved/foundations or /users/saved/shades lists favourites. PUT or DELETE the same path with /ID appended to save or remove a reference.
- GET /analysis/history, /recommendations/history and /tryon/history lists the caller's records. Append /ID for DELETE. The models reserve fields for analysis evidence, ranked prices and private preview images. Signed-in users who enable keepHistory save analysis and recommendation records. Saving a rendered image always requires separate consent.
- POST /feedback takes foundationId, shadeId, rating (1–5) and description. Only verified shades belonging to that product are accepted.

## Catalogue

GET /brands, /foundations and /shades lists public records. Append /ID for one record. Use /foundations?brandId=ID and /foundations/ID/shades for selection. Only verified shades are public.

Administrators use GET and POST at /admin/brands, /admin/foundations, /admin/shades, /admin/mappings and /admin/offers. Append /ID for GET, PUT or PATCH. /admin/products aliases foundations. Use GET /admin/feedback and PATCH /admin/feedback/ID with status reviewed. Writes are audited in the same transaction. The dashboard displays IDs for references. Use HTTPS links for logos and product images.

- Brands have unique normalized names. Foundation identity combines brand, name, formula and size. Each foundation has unique shade names and codes.
- Supply rgb and lab as numeric triples or comma-separated numbers. Verification values are pending, verified or rejected. Review evidence manually before marking verified. Editing a shade increments its revision and sends dependent mappings and offers back for review.
- Mapping pairs are sorted by ID and unique in either direction. Each stores the shade revisions, source, deltaE and compatibility. A mapping cannot reference itself.
- Offers require a canonical https://www.amazon.in/dp/ASIN link with a ten-character uppercase alphanumeric ASIN, pricePaise, UTC checkedAt, availability (unknown, in_stock or out_of_stock) and verification. URL validation does not establish live stock, price or product identity.
- The development catalogue is created only during isolated smoke tests.

## Photograph workflow

1. POST /analysis/upload with multipart photo and consent=true. The file must be a still JPEG, PNG or WebP up to 10 MiB and 20 megapixels. Keep the single-use uploadId returned in data and the HttpOnly proof cookie. DELETE /analysis/upload/ID discards a pending upload.
2. POST /analysis/analyze with uploadId and maxBudgetPaise. The API consumes the upload and sends bytes to the local service. A 422 message gives retake instructions. Expect 410 for expired, consumed or unauthorized handles, 413 for excessive size, 415 for an invalid signature and 503 for service failure.
3. The response includes analysis, withinBudget, outsideBudget, unknownPrice and unavailable. Each result gives the distance to the estimated colour. The closest in-budget ID is bestShadeMatch. No equivalence or purchase claim is made. Only approved in-stock offers checked in the past 24 hours contribute a price. Out-of-stock listings appear separately from unconfirmed prices. This freshness window is provisional.

Pending bytes live in a single Express process for up to five minutes. Eight slots cover pending uploads and active processing. Use one API instance until shared temporary storage and shared limits are available. Disable proxy request-body logging and disk buffering for uploads. Neither service writes photo files. MongoDB stores neither original photographs nor landmarks. Opt-in history stores estimates and the top 30 shade IDs, distances and known prices.

## Cross-brand shade conversion

In the admin catalogue, add the measured shades to their foundations. Enter a measurement source and confirm the D65-2 protocol and verification status. Under Mappings, select the two shades by name, record the measured ΔE00, compatibility assessment and supporting evidence, then choose a review status. An administrator's review is separate from independent wear testing.

POST /api/shades/convert accepts sourceShadeId, maxBudgetPaise and optional boolean includeSourceBrand. Use a whole-rupee budget expressed in paise. GET /api/shades/matches/ID uses the same budget and inclusion parameters as query strings. A signed-in user's saved budget is the GET fallback. Only POST saves opt-in history, including the original shade ID. Neither endpoint needs photo consent or image data.

The original shade is always omitted. By default the converter also omits all other shades from its brand. Both sides must be verified and measured under the same D65-2 protocol. Missing or unapproved sources return 404. Sources without a compatible measurement return 422. No eligible alternatives yields empty groups. A worker outage during comparison returns 503.

The result includes the original product and shade, RGB swatches and the four offer groups used for photo analysis. The default order uses increasing CIEDE2000 distance. Ties prefer a reviewed mapping, matching undertone, matching depth, lower current price and finally shade ID. Compatibility counts one point each for matching undertone and depth labels. It is separate from colour distance and gives no probability of an exact match.

- A reviewed pair must have current revisions for both shades. Stored distance may differ from the freshly computed value by up to 0.05 to allow one decimal place of rounding.
- A larger discrepancy produces a conflict notice and loses the review tie-break. The calculated distance remains visible.
- Missing, unapproved or stale pairs receive a calculated comparison only. Reverse lookups use the same pair.

The browser filters within each group by brand, maximum price, undertone, foundation type and finish. A price cap excludes unknown prices. Eligible cards link to the studio when rendering is enabled. Buy now appears only for reviewed, current listings.

Run npm run smoke -- --vision in backend for the synthetic development catalogue and full browser journey. The test creates temporary brands, colour records, offers and mapping evidence in a disposable database. It exercises both mapping directions, outdated records, conflicting distances, empty results, privacy, inclusion rules, budget boundaries and the admin selectors. No commercial shade equivalences are bundled.

## Virtual try-on

POST /api/tryon/render accepts a multipart photo, shadeId, consent=true and optional coverage (light, medium or full). The default is medium. Send the original on each application. The server resolves a verified D65-2 shade, runs the local worker and returns an uncached PNG. A quality failure returns 422 with retake guidance. No original or rendered photo is stored by this operation.

Signed-in render responses include an X-Preview-Receipt header. POST /api/tryon/save accepts the exact rendered image as multipart image, the receipt, shadeId and separate consent=true. The signature binds the bytes, shade revision, user and coverage. Receipts expire after 15 minutes or an API restart. Render again if one expires. The signing key is local to this single API process.

The saved PNG lives in a private field of the same MongoDB document as the consent time, shade, coverage and renderer version. GET /api/tryon/history returns metadata only. GET /api/tryon/ID returns the owner's PNG. DELETE /api/tryon/ID or DELETE /api/tryon/history/ID removes the whole record. Account deletion also removes saved previews. Downloads and device copies remain under the user's control.

Configure encryption at rest, database access restrictions, backup retention and storage limits before deployment. The current approach targets a single-host pilot. The API accepts at most four concurrent studio uploads and applies a combined per-IP limit of 30 render and save requests per minute.

## Budget recommendations and reviewed offers

POST /api/recommendations accepts the same input as /api/shades/convert. Photo analysis returns its recommendations directly. GET /api/recommendations/budget refreshes the signed-in user's most recent saved run. Supply runId to choose an older run or maxBudgetPaise to override the profile budget. Recalculation uses the current catalogue and the saved source shade or private analysis measurements. It creates no additional history entry.

The cap is inclusive. The closest in-stock shade in budget is bestShadeMatch. The cheapest eligible pack is bestBudgetMatch, with distance order breaking price ties. Both can refer to the same shade. savingsPaise and extraDeltaE describe the price and colour trade-off. There is no calibrated wear tolerance. These are relative comparisons, not equivalence claims. If no reviewed price fits, both IDs are null. Each above-budget row includes overBudgetPaise. Product reference prices never substitute for an offer.

For POST /api/admin/offers and updates, verification requires variantConfirmed=true, nonempty evidence, a verified D65-2 shade, a matching canonical Amazon India /dp/ASIN URL, and a checkedAt timestamp within the last 24 hours. Keep evidence limited to catalogue facts. The server stores the reviewer and a snapshot of the variant and offer. One reviewed ASIN cannot be assigned to multiple shades. An update without explicit re-verification returns a modified offer to pending review. Stale, mismatched and unreviewed listings provide no price or redirect. Of several valid offers the lowest in-stock price wins.

GET /api/offers/ID/buy?v=VERSION accepts the offerId and offerVersion returned on a card. It checks the current catalogue, review, stock, age and version before sending an uncached 302 to the server-constructed Amazon India URL. A changed or expired offer returns 409 with instructions to refresh. The application never uses a client-supplied redirect URL. This checks records in ShadeSync, not a live Amazon feed. Review listing data again before launch.

## Try-on and account integration

GET /api/shades/ID/offer resolves the selected verified D65-2 shade against the same listing rules as recommendations. Try-on uses the returned offer ID and version for the guarded redirect. Signed-in users can submit match ratings for administrator review.

Pending signed-in uploads belong to the session that created them. Logout clears that session's pending uploads. Account deletion clears pending uploads for the entire account. Deleting an analysis removes its associated recommendations in the same database transaction. Saved previews have their own deletion controls.

The browser test creates developmentOnly brands in a temporary replica set. The production server checks for these markers before listening and refuses to start if any exist. Keep test databases separate from commercial data.
