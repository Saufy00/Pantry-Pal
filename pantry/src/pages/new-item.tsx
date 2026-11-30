import { useEffect, useRef, useState } from "react";
import { Layout } from "@/components/layout";
import {
  useCreateItem,
  getListItemsQueryKey,
  getGetItemsSummaryQueryKey,
  getGetNeedsRestockQueryKey,
  getListCategoriesQueryKey,
  getListLocationsQueryKey,
} from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";
import { useLocation } from "wouter";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { ArrowLeft, Calendar } from "lucide-react";
import { Link } from "wouter";
import { ScannerFlow } from "@/components/scanner-flow";
import { assertSavedRecord } from "@/utils/saved-record";
import { ProductAutocomplete } from "@/components/product-autocomplete";
import { addDays, addMonths, format } from "date-fns";
import { AddEntry, type AddEntryHandle, type PhotoSource } from "@/components/add-entry";
import { ProductDialog } from "@/components/product-dialog";
import { prepareImage, UnsupportedImageError } from "@/utils/image-prep";
import { identifyProduct } from "@/services/identify-product";
import {
  blankDraft,
  draftFromIdentified,
  rememberCreatedProducts,
  saveDraft,
  type DraftValues,
  type ProductDraft,
} from "@/services/product-draft";

const IDENTIFY_FAILED_NOTICE = "Couldn't identify the product, please type it in";
const TOO_LARGE_NOTICE = "That photo is too large";

type StatusValue = "in_stock" | "low" | "out";

export default function NewItem() {
  const [, navigate] = useLocation();
  const queryClient = useQueryClient();
  const createItem = useCreateItem();

  const [name, setName] = useState("");
  const [category, setCategory] = useState("");
  const [location, setLocationVal] = useState("Pantry");
  const [status, setStatus] = useState<StatusValue>("in_stock");
  const [quantity, setQuantity] = useState("");
  const [unit, setUnit] = useState("");
  const [minThreshold, setMinThreshold] = useState("");
  const [notes, setNotes] = useState("");
  const [expirationDate, setExpirationDate] = useState<Date | null>(null);

  // Product catalog states
  const [productId, setProductId] = useState<number | null>(null);

  // Snap / "Type it" / barcode-not-found product dialog.
  const entryRef = useRef<AddEntryHandle>(null);
  // Always a fresh object per new draft: the dialog's form is keyed by draft identity.
  const [draft, setDraft] = useState<ProductDraft>(() => blankDraft());
  const [dialogOpen, setDialogOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [readingPhoto, setReadingPhoto] = useState(false);
  const savingRef = useRef(false); // in-flight guard: state alone lets a fast double-click through
  const readingRef = useRef(false);
  const previewUrlRef = useRef<string | null>(null);
  const lastSourceRef = useRef<PhotoSource>("camera");
  // A scanned barcode that a follow-up photo ("Snap product to fill this in", Retake) keeps.
  const scannedBarcodeRef = useRef<string | null>(null);
  // Reuses a product created by a save whose item step failed, so a retry doesn't
  // try to create the same barcode twice.
  const saveApiRef = useRef(rememberCreatedProducts());

  useEffect(
    () => () => {
      if (previewUrlRef.current) URL.revokeObjectURL(previewUrlRef.current);
    },
    [],
  );

  const invalidateItemQueries = () => {
    queryClient.invalidateQueries({ queryKey: getListItemsQueryKey() });
    queryClient.invalidateQueries({ queryKey: getGetItemsSummaryQueryKey() });
    queryClient.invalidateQueries({ queryKey: getGetNeedsRestockQueryKey() });
    queryClient.invalidateQueries({ queryKey: getListCategoriesQueryKey() });
    queryClient.invalidateQueries({ queryKey: getListLocationsQueryKey() });
  };

  const openDialog = (next: ProductDraft) => {
    if (previewUrlRef.current && previewUrlRef.current !== next.previewUrl) {
      URL.revokeObjectURL(previewUrlRef.current);
    }
    previewUrlRef.current = next.previewUrl;
    setDraft(next);
    setDialogOpen(true);
  };

  const closeDialog = () => {
    setDialogOpen(false);
    scannedBarcodeRef.current = null;
  };

  const handlePhoto = async (file: File, source: PhotoSource) => {
    if (readingRef.current || savingRef.current) return;
    readingRef.current = true;
    lastSourceRef.current = source;
    const keepBarcode = scannedBarcodeRef.current;
    const wasOpen = dialogOpen;
    setReadingPhoto(true);
    setDialogOpen(false); // show the page's "Reading label…" state
    try {
      let img;
      try {
        img = await prepareImage(file);
      } catch (err) {
        if (wasOpen) setDialogOpen(true);
        if (err instanceof UnsupportedImageError) {
          toast.error("That photo format isn't supported");
        } else {
          console.error("Preparing photo failed:", err);
          toast.error("Couldn't read that photo, please try another");
        }
        return;
      }
      const outcome = await identifyProduct(img);
      let next: ProductDraft;
      if (outcome.ok) {
        next = draftFromIdentified(outcome.result, img.previewUrl);
        if (!next.barcode && keepBarcode) next = { ...next, barcode: keepBarcode };
      } else {
        const notice = outcome.reason === "too_large" ? TOO_LARGE_NOTICE : IDENTIFY_FAILED_NOTICE;
        next = { ...blankDraft({ barcode: keepBarcode, notice }), previewUrl: img.previewUrl };
      }
      openDialog(next);
    } finally {
      readingRef.current = false;
      setReadingPhoto(false);
    }
  };

  const handleType = () => {
    scannedBarcodeRef.current = null;
    openDialog(blankDraft());
  };

  const handleCreateProduct = (barcode: string) => {
    scannedBarcodeRef.current = barcode;
    openDialog(blankDraft({ barcode }));
  };

  const handleDialogSave = async (values: DraftValues) => {
    if (savingRef.current) return;
    savingRef.current = true;
    setSaving(true);
    try {
      const item = await saveDraft(values, saveApiRef.current);
      saveApiRef.current.forget();
      invalidateItemQueries();
      closeDialog();
      toast.success(`"${item.name}" added to your pantry!`, {
        action: { label: "Snap next", onClick: () => entryRef.current?.openPicker("camera") },
      });
    } catch (err) {
      // Keep the dialog open with what was typed so the user can retry.
      toast.error(err instanceof Error ? err.message : "Couldn't save, please try again");
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();

    if (!name.trim() || !category.trim()) {
      toast.error("Name and category are required.");
      return;
    }

    createItem.mutate(
      {
        data: {
          name: name.trim(),
          category: category.trim(),
          location: location.trim() || "Pantry",
          status,
          quantity: quantity.trim() || undefined,
          unit: unit.trim() || undefined,
          minThreshold: minThreshold.trim() ? parseInt(minThreshold.trim(), 10) : undefined,
          notes: notes.trim() || undefined,
          expirationDate: expirationDate ? expirationDate.toISOString() : undefined,
          productId: productId ?? undefined,
        },
      },
      {
        onSuccess: () => {
          invalidateItemQueries();
          toast.success(`"${name.trim()}" added to your pantry!`);
          navigate("/items");
        },
        onError: (err: any) => {
          const detail = err?.data?.detail || err?.data?.error || err?.message || "Unknown error";
          toast.error(`Failed to create item: ${detail}`);
          console.error("Create item error:", err, "data:", err?.data);
        },
      }
    );
  };

  return (
    <Layout>
      {/* Back link */}
      <Link
        href="/items"
        className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground transition-colors mb-6"
      >
        <ArrowLeft className="w-4 h-4" />
        Back to Pantry
      </Link>

      <div className="max-w-lg">
        <h1 className="text-2xl font-serif font-semibold text-foreground tracking-tight mb-1">
          Add Item
        </h1>
        <p className="text-sm text-muted-foreground mb-8">
          Add a new item to your household stock.
        </p>

        {/* The entry and its scanner sit outside the page form: the dialog and the
            scanner render their own controls, and a nested <form> makes the browser do
            a native submit (page reload) instead of running React's onSubmit. */}
        <div className="mb-8">
          <AddEntry
            ref={entryRef}
            busy={readingPhoto}
            onPhoto={handlePhoto}
            onType={handleType}
            scanSlot={
              <ScannerFlow
                onProductSelected={(product) => {
                  setProductId(product.id ?? null);
                  setName(product.name);
                  if (product.category) setCategory(product.category);
                }}
                onQuickAdd={async (product) => {
                  // Create default pantry item (Qty: 1, Location: Pantry)
                  const created = await createItem.mutateAsync({
                    data: {
                      name: product.name,
                      category: product.category || "Uncategorized",
                      location: location.trim() || "Pantry",
                      status: "in_stock",
                      quantity: "1",
                      productId: product.id,
                    }
                  });
                  // Throws (and the scanner shows the reason) unless a real item came back.
                  assertSavedRecord(created, "Pantry item");

                  // Invalidate caches
                  queryClient.invalidateQueries({ queryKey: getListItemsQueryKey() });
                  queryClient.invalidateQueries({ queryKey: getGetItemsSummaryQueryKey() });
                  queryClient.invalidateQueries({ queryKey: getGetNeedsRestockQueryKey() });
                  queryClient.invalidateQueries({ queryKey: getListCategoriesQueryKey() });

                  toast.success(`"${product.name}" added to pantry!`);
                }}
                onCreateProduct={handleCreateProduct}
              />
            }
          />
        </div>

        <ProductDialog
          open={dialogOpen}
          draft={draft}
          saving={saving}
          onSave={handleDialogSave}
          onClose={closeDialog}
          onRetake={draft.previewUrl ? () => entryRef.current?.openPicker(lastSourceRef.current) : undefined}
          onSnapInstead={
            // Only the scanner's "Create Product" draft: a barcode but no photo yet.
            draft.barcode && !draft.previewUrl
              ? () => entryRef.current?.openPicker("camera")
              : undefined
          }
        />

        <form onSubmit={handleSubmit} className="space-y-5">

          {/* Name */}
          <div className="space-y-2">
            <Label htmlFor="name">
              Name <span className="text-red-500">*</span>
            </Label>
            <ProductAutocomplete
              id="name"
              placeholder="e.g. Olive Oil"
              value={name}
              onChange={(val) => setName(val)}
              onSelectProduct={(product) => {
                setProductId(product.id ?? null);
                setName(product.name);
                if (product.category) setCategory(product.category);
              }}
              name="name"
              required
            />
          </div>

          {/* Category */}
          <div className="space-y-2">
            <Label htmlFor="category">
              Category <span className="text-red-500">*</span>
            </Label>
            <Input
              id="category"
              name="category"
              placeholder="e.g. Cooking, Snacks, Cleaning"
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              required
            />
          </div>

          {/* Location */}
          <div className="space-y-2">
            <Label htmlFor="location">Location</Label>
            <Input
              id="location"
              name="location"
              placeholder="e.g. Pantry, Fridge, Bathroom"
              value={location}
              onChange={(e) => setLocationVal(e.target.value)}
            />
          </div>

          {/* Status */}
          <div className="space-y-2">
            <Label>Status</Label>
            <Select
              name="status"
              value={status}
              onValueChange={(v) => setStatus(v as StatusValue)}
            >
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="in_stock">In Stock</SelectItem>
                <SelectItem value="low">Low</SelectItem>
                <SelectItem value="out">Out</SelectItem>
              </SelectContent>
            </Select>
          </div>

          {/* Quantity, Unit, Min Threshold (3 columns) */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="space-y-2">
              <Label htmlFor="quantity">Quantity</Label>
              <Input
                id="quantity"
                name="quantity"
                type="number"
                min="0"
                step="any"
                placeholder="0"
                value={quantity}
                onChange={(e) => setQuantity(e.target.value)}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="unit">Unit</Label>
              <Input
                id="unit"
                name="unit"
                placeholder="e.g. kg, bottles"
                value={unit}
                onChange={(e) => setUnit(e.target.value)}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="minThreshold">Min Threshold</Label>
              <Input
                id="minThreshold"
                name="minThreshold"
                type="number"
                min="0"
                step="1"
                placeholder="Alert when ≤"
                value={minThreshold}
                onChange={(e) => setMinThreshold(e.target.value)}
              />
            </div>
          </div>

          {/* Expiry Presets */}
          <div className="space-y-3">
            <Label className="flex items-center gap-2">
              <Calendar className="w-4 h-4 text-muted-foreground" />
              Estimated Expiration
            </Label>
            <div className="flex flex-wrap gap-2">
              <Button type="button" variant="outline" size="sm" className="rounded-full" onClick={() => setExpirationDate(addDays(new Date(), 7))}>
                +1 Week
              </Button>
              <Button type="button" variant="outline" size="sm" className="rounded-full" onClick={() => setExpirationDate(addMonths(new Date(), 1))}>
                +1 Month
              </Button>
              <Button type="button" variant="outline" size="sm" className="rounded-full" onClick={() => setExpirationDate(addMonths(new Date(), 3))}>
                +3 Months
              </Button>
              <Button type="button" variant="outline" size="sm" className="rounded-full" onClick={() => setExpirationDate(addMonths(new Date(), 6))}>
                +6 Months
              </Button>
              <Button type="button" variant="ghost" size="sm" className="rounded-full" onClick={() => setExpirationDate(null)}>
                Clear
              </Button>
            </div>
            {expirationDate && (
              <p className="text-sm text-muted-foreground pl-1">
                Expires on: <span className="font-medium text-foreground">{format(expirationDate, "MMM d, yyyy")}</span>
              </p>
            )}
          </div>

          {/* Notes */}
          <div className="space-y-2">
            <Label htmlFor="notes">Notes</Label>
            <textarea
              id="notes"
              name="notes"
              placeholder="Optional notes…"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              rows={3}
              className="flex w-full rounded-md border border-input bg-transparent px-3 py-2 text-sm shadow-sm placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50 resize-none"
            />
          </div>

          {/* Submit */}
          <div className="flex gap-3 pt-2">
            <Button
              type="submit"
              disabled={createItem.isPending}
              className="flex-1 rounded-full"
            >
              {createItem.isPending ? "Adding…" : "Add Item"}
            </Button>
            <Button
              type="button"
              variant="outline"
              className="rounded-full"
              onClick={() => navigate("/items")}
            >
              Cancel
            </Button>
          </div>
        </form>
      </div>
    </Layout>
  );
}
