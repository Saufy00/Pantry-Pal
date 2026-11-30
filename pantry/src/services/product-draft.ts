import { suggestCategory, type Category, type Confidence, type IdentifiedProduct } from "@workspace/shared";
import { createItem, createProduct, type Item, type Product } from "@workspace/api-client-react";
import { assertSavedRecord } from "../utils/saved-record";

export type ProductDraft = {
  name: string;
  brand: string;
  size: string;
  category: Category;
  barcode: string | null;
  confidence: Confidence | "manual";
  notice: string | null;
  previewUrl: string | null;
};

export type DraftValues = ProductDraft & { quantity: string; location: string };

export function draftFromIdentified(r: IdentifiedProduct, previewUrl: string | null): ProductDraft {
  if (!r.readable) {
    return {
      name: "",
      brand: "",
      size: "",
      category: r.category,
      barcode: r.barcode,
      confidence: "low",
      notice: "Couldn't read the label, please type it in",
      previewUrl,
    };
  }
  return {
    name: r.name,
    brand: r.brand ?? "",
    size: r.size ?? "",
    category: r.category,
    barcode: r.barcode,
    confidence: r.confidence,
    notice: r.confidence === "low" ? "Please check these details" : null,
    previewUrl,
  };
}

export function blankDraft(opts?: { barcode?: string | null; notice?: string | null }): ProductDraft {
  return {
    name: "",
    brand: "",
    size: "",
    category: "Other",
    barcode: opts?.barcode ?? null,
    confidence: "manual",
    notice: opts?.notice ?? null,
    previewUrl: null,
  };
}

export function draftWithSuggestedCategory(d: ProductDraft, name: string): ProductDraft {
  const suggested = suggestCategory(name);
  return { ...d, name, category: suggested ?? d.category };
}

export async function saveDraft(
  v: DraftValues,
  api: { createProduct: typeof createProduct; createItem: typeof createItem } = { createProduct, createItem },
): Promise<Item> {
  const name = v.name.trim();
  const brand = v.brand.trim();
  const size = v.size.trim();
  const quantity = v.quantity.trim();
  const location = v.location.trim() || "Pantry";

  let productId: number | undefined;
  if (v.barcode) {
    const product = assertSavedRecord<Product>(
      await api.createProduct({ barcode: v.barcode, name, brand: brand || undefined, category: v.category }),
      "Product",
    );
    productId = product.id;
  }
  const item = await api.createItem({
    name,
    category: v.category,
    location,
    status: "in_stock",
    quantity: quantity || undefined,
    notes: size ? `Size: ${size}` : undefined,
    productId,
  });
  return assertSavedRecord<Item>(item, "Pantry item");
}
