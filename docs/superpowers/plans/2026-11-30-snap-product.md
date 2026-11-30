# Snap Product Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let a user add a pantry item by photographing (or picking a photo of) the product; a vision AI fills name, brand, size and one of 11 fixed categories into a confirmation popup.

**Architecture:** The browser downsizes the photo and posts it to a new `POST /api/products/identify` endpoint, which calls the Gemini REST API with a structured-output schema and returns a validated record. A bottom-sheet `ProductDialog` shows the pre-filled draft; saving creates an item (and a catalogue product only when a barcode is known). The barcode scanner's in-frame "create product" form is replaced by the same dialog. Categories and keyword suggestion live in a new shared workspace package.

**Tech Stack:** TypeScript, React 19 + Vite, Radix Dialog/Select (existing `ui/` components), Express 5, Vitest, `express-rate-limit` (already installed), Gemini REST via `fetch` (no new SDK).

**Spec:** `docs/superpowers/specs/2026-11-30-snap-product-design.md`

## Global Constraints

- Categories are exactly: `Beverages`, `Snacks & Sweets`, `Cooking & Condiments`, `Rice Grains & Noodles`, `Canned & Dry Goods`, `Dairy & Eggs`, `Frozen`, `Fresh Produce`, `Cleaning & Household`, `Personal Care`, `Other`.
- Snap product is the first/primary entry on Add Item; gallery link sits under it; "Scan barcode" and "Type it" are secondary.
- Camera input: `<input type="file" accept="image/*" capture="environment">`; gallery input: same without `capture`; one photo at a time.
- Photo is downscaled in the browser to max edge 1024 px, JPEG quality 0.8, before upload.
- Gemini key only as server env var `GEMINI_API_KEY` (model from `GEMINI_MODEL`, default `gemini-2.5-flash`); never sent to or logged for the client; photos are never stored or logged.
- Nothing is saved without the user pressing Save in the popup; unreadable labels leave fields blank (no guessing).
- The live barcode scanner camera code (`barcode-scanner.tsx`, `utils/camera.ts`) must not change.
- Conventions: Vitest next to the source (`*.test.ts`), run via each package's `test` script (CI runs `pnpm -r --if-present run test`, plus typecheck and build).

## Review Focus

- Photo upload bigger than Express's default 100 kB JSON limit (a normal 1024 px JPEG as base64 is ~150-400 kB): must reach the route, not fail with 413 from the global parser.
- Model answers with a category outside the list, wrong case, or a typo: must become a valid category (never stored raw).
- Model/network failure: empty candidates, non-JSON text, safety block, 429, timeout: user lands in the popup with blank fields and a notice, not a dead end.
- Double tap on Save: exactly one item created.
- Unsupported/corrupt file or a rotated phone photo: clear message for the former, correct orientation for the latter; closing the gallery picker without a file does nothing.

---

### Task 1: Shared package with categories, keyword suggestion and the identified-product type

**Files:**
- Create: `lib/shared/package.json`, `lib/shared/tsconfig.json`, `lib/shared/src/index.ts`, `lib/shared/src/categories.ts`, `lib/shared/src/categories.test.ts`
- Modify: `tsconfig.json` (add `{ "path": "./lib/shared" }` to `references`), `pantry/package.json` and `api-server/package.json` (add `"@workspace/shared": "workspace:*"` to dependencies; add `"test": "vitest run"` to the new package and `vitest` as its devDependency, same version as the other packages)

**Interfaces:**
- Produces (`@workspace/shared`):
  - `CATEGORIES: readonly [...]` (the 11 names above, in that order) and `type Category`
  - `normalizeCategory(raw: unknown): Category` (case/whitespace-insensitive exact match, else `suggestCategory(String(raw))`, else `"Other"`)
  - `suggestCategory(name: string): Category | null` (English + Malay keywords, e.g. kopi/coffee/teh/tea/juice/air→Beverages; beras/rice/mee/noodle→Rice Grains & Noodles; sabun/detergent/pencuci→Cleaning & Household; syampu/shampoo/ubat gigi→Personal Care; minyak/sos/sauce/garam/gula→Cooking & Condiments; susu/milk/telur/egg/cheese→Dairy & Eggs; biskut/chips/coklat→Snacks & Sweets; tin/canned/sardin→Canned & Dry Goods; ayam beku/frozen→Frozen; sayur/buah/fruit→Fresh Produce)
  - `type Confidence = "high" | "medium" | "low"`
  - `type IdentifiedProduct = { name: string; brand: string | null; size: string | null; category: Category; barcode: string | null; confidence: Confidence; readable: boolean }`

- [ ] **Step 1: Write the failing tests** in `categories.test.ts`: `CATEGORIES` has 11 entries ending in `"Other"`; `normalizeCategory("beverages")` and `("  Beverages ")` → `"Beverages"`; `normalizeCategory("Instant Coffee")` → `"Beverages"`; `normalizeCategory("zzz")`, `(undefined)`, `("")` → `"Other"`; `suggestCategory("Nescafe Gold Kopi")` → `"Beverages"`, `("Beras Faiza 5kg")` → `"Rice Grains & Noodles"`, `("Sabun Dettol")` → `"Cleaning & Household"`, `("Mystery item")` → `null`; matching is case-insensitive and word-based (`"tea"` must not match inside `"steak"`).
- [ ] **Step 2: Run** `pnpm install && pnpm --filter @workspace/shared test` — expected FAIL (module missing).
- [ ] **Step 3: Implement** the package per the interface above (`package.json` copies `lib/db`'s shape: `"type": "module"`, `"exports": { ".": "./src/index.ts" }`; `tsconfig.json` copies `lib/db/tsconfig.json`; `index.ts` re-exports `categories.ts`). Keyword table is a `Record<Category, string[]>`; match on whole words after lower-casing and splitting on non-letters.
- [ ] **Step 4: Run** `pnpm --filter @workspace/shared test && pnpm run typecheck` — expected PASS.
- [ ] **Step 5: Commit** `feat(shared): fixed categories, keyword suggestion, IdentifiedProduct type`.

---

### Task 2: Gemini identify service (server)

**Files:**
- Create: `api-server/src/services/identify.service.ts`, `api-server/src/services/identify.service.test.ts`

**Interfaces:**
- Consumes: `IdentifiedProduct`, `normalizeCategory` from `@workspace/shared`.
- Produces:
  - `class IdentifyError extends Error { kind: "not_configured" | "quota" | "upstream" | "bad_response" }`
  - `buildGeminiRequest(imageBase64: string, mimeType: string): object` (generateContent body: text prompt + `inline_data`, `generationConfig.responseMimeType = "application/json"` and a `responseSchema` with the seven fields, `category` as an enum of `CATEGORIES`; prompt says: read only what is printed on the packaging, answer `readable: false` and empty strings if the label cannot be read, never guess, include `barcode` only if digits are visible)
  - `parseGeminiResponse(json: unknown): IdentifiedProduct` (reads `candidates[0].content.parts[0].text`, `JSON.parse`, normalizes category with `normalizeCategory`, keeps `barcode` only if `/^\d{8,14}$/`, trims strings, empty string → `null` for brand/size; `readable:false` → name `""`, confidence `"low"`; throws `IdentifyError("bad_response")` on missing candidates, safety block (`promptFeedback.blockReason`), non-JSON or missing name when readable)
  - `identifyProduct(img: { base64: string; mimeType: string }, deps?: { fetch?: typeof fetch; apiKey?: string; model?: string; timeoutMs?: number }): Promise<IdentifiedProduct>` (POST `https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent`, header `x-goog-api-key`; no key → `not_configured`; HTTP 429 → `quota`; other non-2xx or network/timeout (default 20 000 ms, `AbortController`) → `upstream`)

- [ ] **Step 1: Write the failing tests** with a fake `fetch`: success maps fields; category `"beverage"`/`"DRINKS"`/`"Hot Sauce"` normalize to a valid category; `"Rice"` string for `barcode` becomes `null`, `"9556041611152"` is kept; `readable:false` gives blank name; empty candidates, `blockReason`, and `"not json"` each throw `bad_response`; 429 → `quota`; 500 → `upstream`; fetch rejecting → `upstream`; missing `apiKey` → `not_configured` **and the fake fetch is never called**; request body contains the key only in the `x-goog-api-key` header, never in the URL or body.
- [ ] **Step 2: Run** `pnpm --filter @workspace/api-server test -- identify` — expected FAIL.
- [ ] **Step 3: Implement** the three functions and `IdentifyError` in `identify.service.ts`; `apiKey` defaults to `process.env.GEMINI_API_KEY`, `model` to `process.env.GEMINI_MODEL ?? "gemini-2.5-flash"`.
- [ ] **Step 4: Run** the same command — expected PASS.
- [ ] **Step 5: Commit** `feat(api): Gemini-based product identification service`.

---

### Task 3: `POST /api/products/identify` route with body limit and rate limit

**Files:**
- Create: `api-server/src/routes/identify.ts`, `api-server/src/routes/identify.test.ts`
- Modify: `api-server/src/routes/index.ts` (mount router), `api-server/src/app.ts` (mount a larger JSON parser for this path **before** the global `app.use(express.json())`), `.env.example` (document `GEMINI_API_KEY`, `GEMINI_MODEL`)

**Interfaces:**
- Consumes: `identifyProduct`, `IdentifyError` (Task 2).
- Produces: HTTP `POST /api/products/identify`, body `{ image: string /* base64, no data: prefix */, mimeType: "image/jpeg" | "image/png" | "image/webp" }`; `200` with an `IdentifiedProduct`; `400 { error: "invalid_image" }`; `413 { error: "image_too_large" }` when `image.length > 1_500_000`; `502 { error: "identify_failed" }` for `bad_response`/`upstream`; `503 { error: "identify_unavailable" }` for `not_configured`/`quota`. Error bodies never contain upstream text. Route-specific limiter: 10 requests/minute per IP (`express-rate-limit`), returning `429 { error: "too_many_requests" }`. Export `createIdentifyRouter(deps?: { identify?: typeof identifyProduct })` so tests inject a fake.

- [ ] **Step 1: Write the failing tests** (start the Express app from `app.ts` on port 0 with Node `http`, post with `fetch`, inject a fake `identify` through the router factory where needed): valid body → 200 JSON; **a ~400 kB base64 body reaches the route and gets 200 (not 413 from the global parser)**; body over 1.5 MB → 413 `image_too_large`; wrong `mimeType` → 400; missing `image` → 400; `IdentifyError("not_configured")` → 503 and `quota` → 503; `upstream` → 502; response bodies never include the fake error's message text; 11th request within a minute → 429.
- [ ] **Step 2: Run** `pnpm --filter @workspace/api-server test -- identify` — expected FAIL.
- [ ] **Step 3: Implement** the router and mount it; in `app.ts` add `app.use("/api/products/identify", express.json({ limit: "1.5mb" }))` immediately before the existing `express.json()` line (body-parser skips already-parsed bodies). Log failures with `req.log.error` using only `err.kind`.
- [ ] **Step 4: Run** the tests, then `pnpm --filter @workspace/api-server build` — expected PASS / build OK.
- [ ] **Step 5: Commit** `feat(api): POST /api/products/identify`.

---

### Task 4: Photo preparation in the browser

**Files:**
- Create: `pantry/src/utils/image-prep.ts`, `pantry/src/utils/image-prep.test.ts`

**Interfaces:**
- Produces:
  - `MAX_EDGE = 1024`, `JPEG_QUALITY = 0.8`
  - `computeScaledSize(width: number, height: number, maxEdge?: number): { width: number; height: number }` (keeps aspect ratio, never upscales, rounds to integers, minimum 1)
  - `type PreparedImage = { base64: string; mimeType: "image/jpeg"; previewUrl: string }`
  - `class UnsupportedImageError extends Error`
  - `prepareImage(file: File): Promise<PreparedImage>` (`createImageBitmap(file, { imageOrientation: "from-image" })`, draw to a canvas at the scaled size, `canvas.toDataURL("image/jpeg", JPEG_QUALITY)`, base64 without the `data:` prefix; `previewUrl` is a small object URL of the same canvas; decode failure or a non-image type → `UnsupportedImageError`)

- [ ] **Step 1: Write the failing tests** for `computeScaledSize` only (pure, node env): 4000×3000 → 1024×768; 3000×4000 → 768×1024; 800×600 → 800×600 (no upscale); 1×5000 → 1×1024 (min 1); 1024×1024 → unchanged.
- [ ] **Step 2: Run** `pnpm --filter @workspace/pantry test -- image-prep` — expected FAIL.
- [ ] **Step 3: Implement** both functions; `prepareImage` is verified in Task 8's browser run (canvas/createImageBitmap are not available in the node test environment).
- [ ] **Step 4: Run** the tests and `pnpm --filter @workspace/pantry typecheck` — expected PASS.
- [ ] **Step 5: Commit** `feat(pantry): downscale and orient photos before upload`.

---

### Task 5: Client identify service

**Files:**
- Create: `pantry/src/services/identify-product.ts`, `pantry/src/services/identify-product.test.ts`

**Interfaces:**
- Consumes: `IdentifiedProduct` (`@workspace/shared`), `PreparedImage` (Task 4).
- Produces:
  - `type IdentifyOutcome = { ok: true; result: IdentifiedProduct } | { ok: false; reason: "unavailable" | "failed" | "offline" | "too_large" }`
  - `identifyProduct(img: Pick<PreparedImage, "base64" | "mimeType">, fetchImpl?: typeof fetch): Promise<IdentifyOutcome>` (POST `/api/products/identify`; 200 → `ok`; 503/429 → `unavailable`; 413 → `too_large`; other non-2xx or malformed JSON → `failed`; fetch throws or `navigator.onLine === false` → `offline`; response JSON is validated to have a string `name` and a category from `CATEGORIES`, else `failed`)

- [ ] **Step 1: Write the failing tests** with a fake fetch covering each mapping above, including a 200 whose JSON lacks `name` → `failed`, and a 200 whose body is an HTML string (checkpoint page) → `failed`.
- [ ] **Step 2: Run** `pnpm --filter @workspace/pantry test -- identify-product` — expected FAIL.
- [ ] **Step 3: Implement** `identifyProduct`.
- [ ] **Step 4: Run** the tests — expected PASS.
- [ ] **Step 5: Commit** `feat(pantry): client for the identify endpoint`.

---

### Task 6: Draft helpers and saving

**Files:**
- Create: `pantry/src/services/product-draft.ts`, `pantry/src/services/product-draft.test.ts`

**Interfaces:**
- Consumes: `IdentifiedProduct`, `Category`, `suggestCategory` (`@workspace/shared`); `assertSavedRecord` (`pantry/src/utils/saved-record.ts`); `createProduct`, `createItem`, `Item` (`@workspace/api-client-react`).
- Produces:
  - `type ProductDraft = { name: string; brand: string; size: string; category: Category; barcode: string | null; confidence: Confidence | "manual"; notice: string | null; previewUrl: string | null }`
  - `type DraftValues = ProductDraft & { quantity: string; location: string }`
  - `draftFromIdentified(r: IdentifiedProduct, previewUrl: string | null): ProductDraft` (copies `barcode` from the result so a label-read barcode creates a linked product on save; `readable:false` → blank fields, `confidence: "low"`, notice "Couldn't read the label, please type it in"; confidence `"low"` with a name → notice "Please check these details")
  - `blankDraft(opts?: { barcode?: string | null; notice?: string | null }): ProductDraft` (category `"Other"`, `confidence: "manual"`)
  - `draftWithSuggestedCategory(d: ProductDraft, name: string): ProductDraft` (updates `name`; sets `category` from `suggestCategory(name)` when it returns one, else keeps the current category)
  - `saveDraft(v: DraftValues, api?: { createProduct: typeof createProduct; createItem: typeof createItem }): Promise<Item>` (barcode present → `createProduct({ barcode, name, brand: brand || undefined, category })`, then `createItem` with that `productId`; no barcode → `createItem` only; item gets `quantity`, `location` (default `"Pantry"`), `status: "in_stock"`, `category`, and `notes: "Size: <size>"` when size is non-empty; results pass through `assertSavedRecord`)

- [ ] **Step 1: Write the failing tests**: unreadable result → blank draft with the notice; low-confidence → notice; high-confidence → no notice; `blankDraft({ barcode: "123" })` keeps the barcode; `draftWithSuggestedCategory(d, "Kopi O")` → `Beverages`, `("Mystery")` keeps the previous category; `saveDraft` with a fake api: no barcode → `createProduct` not called, item has `productId` undefined and `notes` set from size; with barcode → product created first and its id passed to `createItem`; a fake `createItem` returning an HTML string → throws "was not saved".
- [ ] **Step 2: Run** `pnpm --filter @workspace/pantry test -- product-draft` — expected FAIL.
- [ ] **Step 3: Implement** the helpers.
- [ ] **Step 4: Run** the tests and typecheck — expected PASS.
- [ ] **Step 5: Commit** `feat(pantry): product draft helpers and save logic`.

---

### Task 7: ProductDialog (bottom-sheet popup)

**Files:**
- Create: `pantry/src/components/product-dialog.tsx`

**Interfaces:**
- Consumes: `ProductDraft`, `DraftValues`, `draftWithSuggestedCategory` (Task 6); `Dialog`, `DialogContent`, `DialogHeader`, `DialogTitle`, `DialogDescription` from `@/components/ui/dialog`; `Select*` from `@/components/ui/select`; `CATEGORIES`.
- Produces: `ProductDialog(props: { open: boolean; draft: ProductDraft; saving: boolean; onSave: (v: DraftValues) => void; onRetake?: () => void; onClose: () => void; onSnapInstead?: () => void })`. Fields: name (autofocus), brand, size, category `Select` (11 categories), quantity (default `"1"`), location (default `"Pantry"`); thumbnail when `draft.previewUrl`; notice line when `draft.notice`; buttons Save to pantry (disabled while `saving` or name empty), Retake (only if `onRetake`), Cancel, and "Snap product to fill this in" (only if `onSnapInstead`). Bottom-sheet styling on small screens (anchored bottom, rounded top, max height 90vh, scroll). Editing the name re-suggests the category only until the user picks a category by hand.

- [ ] **Step 1: Implement** the component per the interface (no unit test: behaviour is verified in Task 8's browser run; logic already tested in Task 6).
- [ ] **Step 2: Run** `pnpm --filter @workspace/pantry typecheck` — expected no errors.
- [ ] **Step 3: Commit** `feat(pantry): ProductDialog bottom-sheet`.

---

### Task 8: Wire Add Item: Snap-first entry, gallery, "Type it", and barcode "Not Found" → dialog

**Files:**
- Modify: `pantry/src/pages/new-item.tsx`, `pantry/src/components/scanner-flow.tsx`
- Create: `pantry/src/components/add-entry.tsx` (the three entry buttons and the two hidden file inputs)

**Interfaces:**
- Consumes: Tasks 4-7. `ScannerFlow` gains a prop `onCreateProduct: (barcode: string) => void`.
- Produces: `AddEntry(props: { onPhoto: (file: File) => void; onScan: () => void; onType: () => void; busy: boolean })` rendering "📸 Snap product" (primary, first; triggers the `capture="environment"` input), an "or choose from photos" link (triggers the input without `capture`), "Scan barcode", "Type it". Both inputs reset `value` after each pick and ignore an empty selection (picker cancelled).

- [ ] **Step 1: Implement `AddEntry`**, then in `new-item.tsx` hold page state `{ dialogOpen, draft, saving }`: `onPhoto` → `prepareImage` (`UnsupportedImageError` → toast "That photo format isn't supported") → show "Reading label…" busy state → `identifyProduct` → open the dialog with `draftFromIdentified` (or `blankDraft({ notice })` when `ok:false`: unavailable/failed/offline get "Couldn't identify the product, please type it in", too_large gets "That photo is too large"); `onType` → open the dialog with `blankDraft()`; `onScan` → show the existing `ScannerFlow`. Save → `saveDraft`, invalidate the same query keys the page already invalidates (items, summary, needs-restock, categories, locations), close the dialog, and show a success toast with a "Snap next" action that triggers the camera input again. `saving` flag blocks double submits.
- [ ] **Step 2: Change `scanner-flow.tsx`**: remove the in-frame `creating` form and phase; the not-found "Create Product" button calls `onCreateProduct(barcode)` and returns the flow to `idle`. In `new-item.tsx` that opens the dialog with `blankDraft({ barcode })` and `onSnapInstead` set to trigger the camera input. Remove now-unused imports (`useCreateProduct`) from `scanner-flow.tsx`; the `found`/`added` flows stay as they are.
- [ ] **Step 3: Run** `pnpm run typecheck && pnpm -r --if-present run test && pnpm run build` — expected all pass.
- [ ] **Step 4: Verify in headless Chromium** (Playwright is preinstalled; scripts live in the scratchpad, not committed): start a local Postgres, the API with `GEMINI_API_KEY` unset, and `vite preview`; route `POST /api/products/identify` in the browser to return a fixed JSON; then check, for **both** `setInputFiles` on the camera input and on the gallery input (use a 3000×4000 JPEG with EXIF rotation): dialog opens pre-filled with name/brand/category and a thumbnail; Save creates exactly one item (double-click Save → still one row in `items`); the item appears on `/items`; with the identify route returning 503 the dialog opens blank with the notice; "Type it" opens a blank dialog and typing "Kopi O" switches the category to Beverages; an HTML file renamed `.jpg` shows the unsupported-format toast; choosing no file does nothing; barcode path: Not Found → Create Product → dialog (not inside the camera frame) → Save creates product + item. Expected: all pass, no console errors.
- [ ] **Step 5: Commit** `feat(pantry): snap-first Add Item with product dialog`.

---

### Task 9: Docs, privacy text, data migration, ship

**Files:**
- Modify: `pantry/src/pages/privacy.tsx` (state that photos are sent to Google for analysis and are not stored), `README.md` or `replit.md` (env vars `GEMINI_API_KEY`, `GEMINI_MODEL`), `docs/superpowers/specs/2026-11-30-snap-product-design.md` (status → Approved/Implemented)

- [ ] **Step 1: Update** the privacy page and docs.
- [ ] **Step 2: Run** `pnpm run typecheck && pnpm -r --if-present run test && pnpm run build` — expected all pass; commit `docs: privacy and env docs for Snap product`.
- [ ] **Step 3: Push** the branch and confirm CI is green on the PR (`gh api repos/Saufy00/Pantry-Pal/commits/<sha>/check-runs`).
- [ ] **Step 4: Migrate existing data** with the Supabase connector (`execute_sql` on project `yhpyoplzijqjqwgaekyy`): first `select id, category from items union all select id, category from products` to look at current values, then update each non-list category to its list match (today: "Instant Coffee" → `Beverages`) in both tables; re-select to confirm every category is in the list.
- [ ] **Step 5: Update the PR description** to list the Snap product work; then tell the owner the remaining manual steps: delete the exposed Gemini key, create a new free-tier key, add `GEMINI_API_KEY` in Vercel for Preview and Production, redeploy, and try a real label on the phone.
