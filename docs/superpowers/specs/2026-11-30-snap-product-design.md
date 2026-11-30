# Snap Product: add items by photo, with automatic categories

Status: DRAFT, awaiting approval. Date: 2026-11-30.

## Intent and why

Adding an item today means scanning a barcode, and when the product is unknown
you fill a form by hand (name, brand, category) inside the camera frame.
For Malaysian products that is the common case: the free catalogues
(Open Food Facts and sisters) cover them poorly, GS1 Malaysia has no public
API, and many pantry items have no usable barcode at all (sachets, loose bags).
The owner wants adding an item to be fast and to not require inventing a category.

Idea: photograph the product and let a vision AI read the label
(brand, product name, size) and choose a category. The user only confirms.

## Goals

- **Snap product is the first and primary way to add an item.** The photo can be
  taken on the spot **or picked from the phone's existing photos**. Barcode scan
  and "type it" remain available as secondary options.
- One photo gives a pre-filled, editable confirmation (name, brand, size, category).
- Confirmation is a **separate popup**, not an overlay inside the camera frame.
- Categories are **automatic** from a short fixed list; the user only changes a
  wrong one with one tap.
- Barcode "Not Found" opens the same popup, so there is one add-product UI.
- Everything works with no AI available: manual entry with a category suggested
  from keywords as the user types.

## Non-goals

- Scraping Shopee / Lotus's or any retailer site.
- Paid barcode databases; contributing products back to Open Food Facts.
- Several products in one photo; picking several photos at once; batch
  shopping-trip mode.
- Authentication or multi-household support.

## Anti-goals (a failure even if it "works")

- Saving AI guesses silently. Nothing is saved without the user confirming.
- Invented product names. If the label is unreadable the fields stay blank.
- Leaking the API key to the browser, or letting strangers spend it.
- Regressing the barcode scanner, which took many iterations to stabilise.

## Constraints

- Hosting: Vercel serverless; request bodies are limited (about 4.5 MB), so the
  browser downscales photos before upload (target about 1024 px, JPEG, a few hundred KB).
- The app has **no authentication**: any visitor can call the API. A public
  "identify" endpoint would let strangers use the Gemini key. Mitigation: keep the
  key on the free tier with no billing attached (a hard cap, no surprise cost),
  limit image size, and add a simple per-IP rate limit.
- The Gemini key must be a **new** key (the first one was pasted in chat and is
  exposed), stored only as the server env var `GEMINI_API_KEY` in Vercel.
- Photos are sent to Google for analysis and are not stored by the app. Say so in
  the privacy page, which currently only mentions Supabase.
- The build sandbox cannot reach the Gemini API (the session proxy did not inject
  the key), so real-label accuracy can only be verified on the owner's device.
  Server logic is tested against recorded/mocked Gemini responses.

## Approaches considered

1. **Photo to vision AI, barcode as secondary (chosen).** Works for sachets,
   unbarcoded and unknown products; one call also yields the category.
   Costs: needs the key; 2-4 s per lookup; weaker on plain, unlabelled items.
2. **Barcode first, photo as fallback.** Cheapest, keeps the scanner as the main path,
   but the main path is the one that fails for this household's products.
3. **Keyword rules from a typed name only.** Free and instant, but the user still
   identifies everything by hand. Kept as the offline fallback for categories.

The owner chose approach 1 with Snap product as the first option.

## Design

### Entry (Add Item page)

```
[ 📸 Snap product ]   <- primary, first (opens the phone camera)
  or choose from photos    <- small link under it (opens the gallery)
[ 📷 Scan barcode ]   [ ✏️ Type it ]
```

### Snap flow

1. **Get the photo from one of two sources**, both as plain file inputs:
   - *Take photo*: `<input type="file" accept="image/*" capture="environment">`
     opens the phone's native camera.
   - *Choose from photos*: the same input **without** `capture` opens the gallery
     / file picker. One photo at a time. Both feed the same pipeline.
   Using the native camera is my call:
   it avoids the `getUserMedia` problems seen on this phone (black feed, facingMode
   freeze, lens selection) and gives full-resolution, focused photos. The live
   barcode scanner keeps its own camera code unchanged.
2. Browser downscales the photo, shows a "Reading label..." state. Gallery photos
   can be very large (12 MP and up) and carry an EXIF rotation, so downscaling
   must apply the orientation (e.g. `createImageBitmap` with
   `imageOrientation: "from-image"`) and cope with HEIC/odd formats by showing
   "That photo format isn't supported" instead of failing silently. A screenshot
   or a photo of a shop shelf is still just a photo: the AI reads what it can.
   A picked photo is shown as a thumbnail in the popup so the user can see what
   was analysed.
3. `POST /api/products/identify` with the image. The server calls Gemini with a
   structured-output schema and returns:
   `{ name, brand, size, category, barcode (digits if visible), confidence, readable }`.
   The category is constrained to the fixed list; anything else becomes "Other".
4. A **bottom-sheet popup** (dialog) opens pre-filled. Fields: name, brand, size,
   category (select), quantity (default 1), location (default Pantry).
   Buttons: Save to pantry / Retake / Cancel.
   - confidence low: fields marked "please check".
   - not readable or AI error: fields blank with "Couldn't read the label, type it in".
5. After saving, the popup offers "Snap next" for quick repeats. One item at a
   time (my call).

### Saving

- Snap items are saved as **items without a catalogue product** (`productId` null);
  the `products` table requires a barcode, which a photo may not have. If digits
  were read from the label (or later scanned), a product is created and linked. (My call.)
- Barcode path unchanged except: "Barcode Not Found > Create Product" opens the same
  popup with the barcode attached and a category suggested from keywords; the popup
  also offers "Snap product to fill this in".

### Categories

Fixed list (shared constant, used by client and server):
Beverages, Snacks & Sweets, Cooking & Condiments, Rice Grains & Noodles,
Canned & Dry Goods, Dairy & Eggs, Frozen, Fresh Produce, Cleaning & Household,
Personal Care, Other.

- Offline/no-AI fallback: keyword rules in English and Malay (e.g. kopi, teh,
  beras, sabun, minyak) that suggest a category as the user types a name.
- Existing data: one-time migration mapping current categories to the list
  (today: "Instant Coffee" becomes "Beverages"; 1 item, 1 product).

### Server

- New route `POST /api/products/identify`: validates image type and size,
  rate-limits, calls Gemini (model name configurable, default a current Flash
  model), validates and normalises the JSON, never returns raw model text.
- Missing key or quota exhausted returns a clear 503 and the UI falls back to manual.
- Logs failures server-side; never logs or returns the key or the image.

### Testing

- Unit: response validation and category normalisation, keyword category rules,
  image downscale sizing and orientation, error mapping.
- API: endpoint tests with a mocked Gemini client (success, low confidence,
  unreadable, malformed JSON, quota error, oversized image).
- Browser: headless Chromium with a mocked identify endpoint through the whole
  snap > popup > save > pantry list flow, for both the camera input and the
  gallery input (file upload with a sample label image, including a rotated one).
- Manual on the owner's phone: real labels (needs the real key).

## Left to the builder

Popup visuals and animation, exact Gemini model and prompt wording, confidence
thresholds, rate-limit numbers, and keyword lists.

## Open items (owner to action)

- Delete the exposed Gemini key; create a new free-tier key; add it in Vercel
  as `GEMINI_API_KEY` for Preview and Production.
- Privacy page wording update (included in the work).
