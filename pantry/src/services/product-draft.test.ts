import { describe, it, expect, vi } from "vitest";
import type { IdentifiedProduct } from "@workspace/shared";
import {
  blankDraft,
  draftFromIdentified,
  draftWithSuggestedCategory,
  applyScannedBarcode,
  rememberCreatedProducts,
  saveDraft,
  type DraftValues,
} from "./product-draft";

const ident = (o: Partial<IdentifiedProduct> = {}): IdentifiedProduct => ({
  name: "Milo",
  brand: "Nestle",
  size: "400g",
  barcode: null,
  category: "Beverages",
  readable: true,
  confidence: "high",
  ...o,
});

const values = (o: Partial<DraftValues> = {}): DraftValues => ({
  name: " Milo ",
  brand: " Nestle ",
  size: " 400g ",
  category: "Beverages",
  barcode: null,
  confidence: "high",
  notice: null,
  previewUrl: null,
  quantity: " 2 ",
  location: " ",
  ...o,
});

function fakeApi() {
  return {
    createProduct: vi.fn(async (p: any) => ({ id: 7, ...p })),
    createItem: vi.fn(async (i: any) => ({ id: 9, ...i })),
  };
}

describe("draftFromIdentified", () => {
  it("blanks unreadable results", () => {
    const d = draftFromIdentified(ident({ readable: false, category: "Other", barcode: "123" }), "blob:x");
    expect(d).toMatchObject({
      name: "", brand: "", size: "", category: "Other", barcode: "123", confidence: "low",
      notice: "Couldn't read the label, please type it in", previewUrl: "blob:x",
    });
  });
  it("notices low confidence", () => {
    expect(draftFromIdentified(ident({ confidence: "low" }), null).notice).toBe("Please check these details");
  });
  it("no notice when confident", () => {
    const d = draftFromIdentified(ident(), null);
    expect(d.notice).toBeNull();
    expect(d.name).toBe("Milo");
    expect(d.brand).toBe("Nestle");
  });
});

describe("blankDraft", () => {
  it("keeps barcode", () => {
    expect(blankDraft({ barcode: "123" })).toMatchObject({ barcode: "123", category: "Other", confidence: "manual", notice: null });
  });
});

describe("draftWithSuggestedCategory", () => {
  it("suggests a category", () => {
    expect(draftWithSuggestedCategory(blankDraft(), "Kopi O")).toMatchObject({ name: "Kopi O", category: "Beverages" });
  });
  it("keeps category when no suggestion", () => {
    const d = { ...blankDraft(), category: "Snacks & Sweets" as const };
    expect(draftWithSuggestedCategory(d, "Mystery")).toMatchObject({ name: "Mystery", category: "Snacks & Sweets" });
  });
});

describe("saveDraft", () => {
  it("creates item only without barcode", async () => {
    const api = fakeApi();
    await saveDraft(values(), api as any);
    expect(api.createProduct).not.toHaveBeenCalled();
    const item = api.createItem.mock.calls[0][0];
    expect(item).toMatchObject({
      name: "Milo", category: "Beverages", location: "Pantry", quantity: "2", status: "in_stock", notes: "Size: 400g",
    });
    expect(item.productId).toBeUndefined();
  });
  it("omits empty quantity and notes", async () => {
    const api = fakeApi();
    await saveDraft(values({ quantity: "  ", size: " " }), api as any);
    const item = api.createItem.mock.calls[0][0];
    expect(item.quantity).toBeUndefined();
    expect(item.notes).toBeUndefined();
  });
  it("creates product first with barcode", async () => {
    const api = fakeApi();
    await saveDraft(values({ barcode: "123", brand: " " }), api as any);
    expect(api.createProduct).toHaveBeenCalledWith({ barcode: "123", name: "Milo", brand: undefined, category: "Beverages" });
    expect(api.createItem.mock.calls[0][0].productId).toBe(7);
  });
  it("throws when item response is HTML", async () => {
    const api = fakeApi();
    api.createItem.mockResolvedValue("<html>hi</html>" as any);
    await expect(saveDraft(values(), api as any)).rejects.toThrow(/was not saved/);
  });
});

describe("rememberCreatedProducts", () => {
  it("does not re-create a product already created for the same barcode", async () => {
    const api = fakeApi();
    api.createItem.mockRejectedValueOnce(new Error("HTTP 500: item failed"));
    const remembering = rememberCreatedProducts(api as any);
    await expect(saveDraft(values({ barcode: "123" }), remembering)).rejects.toThrow(/item failed/);
    const item = await saveDraft(values({ barcode: "123" }), remembering);
    expect(api.createProduct).toHaveBeenCalledTimes(1);
    expect(api.createItem).toHaveBeenCalledTimes(2);
    expect(item).toMatchObject({ id: 9, productId: 7 });
  });
  it("creates separate products for different barcodes", async () => {
    const api = fakeApi();
    const remembering = rememberCreatedProducts(api as any);
    await saveDraft(values({ barcode: "123" }), remembering);
    await saveDraft(values({ barcode: "456" }), remembering);
    expect(api.createProduct).toHaveBeenCalledTimes(2);
  });
  it("does not remember a non-record response", async () => {
    const api = fakeApi();
    api.createProduct.mockResolvedValueOnce("<html>checkpoint</html>" as any);
    const remembering = rememberCreatedProducts(api as any);
    await expect(saveDraft(values({ barcode: "123" }), remembering)).rejects.toThrow(/was not saved/);
    await saveDraft(values({ barcode: "123" }), remembering);
    expect(api.createProduct).toHaveBeenCalledTimes(2);
  });
  it("forget() clears remembered products", async () => {
    const api = fakeApi();
    const remembering = rememberCreatedProducts(api as any);
    await saveDraft(values({ barcode: "123" }), remembering);
    remembering.forget();
    await saveDraft(values({ barcode: "123" }), remembering);
    expect(api.createProduct).toHaveBeenCalledTimes(2);
  });
});

describe("applyScannedBarcode", () => {
  const withBarcode = (barcode: string | null) => draftFromIdentified(ident({ barcode }), "blob:x");
  it("scanned barcode wins over a different AI barcode", () => {
    expect(applyScannedBarcode(withBarcode("111"), "999").barcode).toBe("999");
  });
  it("scanned null keeps the AI barcode", () => {
    expect(applyScannedBarcode(withBarcode("111"), null).barcode).toBe("111");
  });
  it("scanned set + AI null gives the scanned barcode", () => {
    expect(applyScannedBarcode(withBarcode(null), "999").barcode).toBe("999");
  });
  it("does not mutate the input draft", () => {
    const d = withBarcode("111");
    const out = applyScannedBarcode(d, "999");
    expect(d.barcode).toBe("111");
    expect(out).not.toBe(d);
    expect(out).toMatchObject({ name: "Milo", previewUrl: "blob:x" });
  });
});
