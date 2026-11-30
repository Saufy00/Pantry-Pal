import { useState } from "react";
import { Layout } from "@/components/layout";
import {
  useCreateItem,
  useCreateProduct,
  getListItemsQueryKey,
  getGetItemsSummaryQueryKey,
  getGetNeedsRestockQueryKey,
  getListCategoriesQueryKey,
  getListLocationsQueryKey,
  useListCategories,
  useListLocations,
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
import { ArrowLeft, Calendar, ChevronDown } from "lucide-react";
import { Link } from "wouter";
import { ScannerFlow } from "@/components/scanner-flow";
import { ProductAutocomplete } from "@/components/product-autocomplete";
import { addDays, addMonths, format } from "date-fns";

type StatusValue = "in_stock" | "low" | "out";

const DEFAULT_LOCATIONS = ["Pantry", "Fridge", "Freezer"];

export default function NewItem() {
  const [, navigate] = useLocation();
  const queryClient = useQueryClient();
  const createItem = useCreateItem();

  const [name, setName] = useState("");
  const [category, setCategory] = useState("");
  const [location, setLocationVal] = useState("Pantry");
  const [status, setStatus] = useState<StatusValue>("in_stock");
  const [quantity, setQuantity] = useState("1");
  const [unit, setUnit] = useState("");
  const [minThreshold, setMinThreshold] = useState("");
  const [notes, setNotes] = useState("");
  const [expirationDate, setExpirationDate] = useState<Date | null>(null);

  // Product catalog states
  const [productId, setProductId] = useState<number | null>(null);

  // Suggestions from what already exists, so categories and places stay consistent
  const categories = useListCategories();
  const locations = useListLocations();
  const locationOptions = Array.from(
    new Set([...DEFAULT_LOCATIONS, ...(locations.data?.map((l) => l.location) ?? [])]),
  );
  const [otherLocation, setOtherLocation] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const showOtherInput = otherLocation || !locationOptions.includes(location);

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
          queryClient.invalidateQueries({ queryKey: getListItemsQueryKey() });
          queryClient.invalidateQueries({ queryKey: getGetItemsSummaryQueryKey() });
          queryClient.invalidateQueries({ queryKey: getGetNeedsRestockQueryKey() });
          queryClient.invalidateQueries({ queryKey: getListCategoriesQueryKey() });
          queryClient.invalidateQueries({ queryKey: getListLocationsQueryKey() });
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
        className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground transition-colors mb-3 min-h-11"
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

        <form onSubmit={handleSubmit} className="space-y-5">
          {/* Scanner Flow */}
          <ScannerFlow 
            onProductSelected={(product) => {
              setProductId(product.id ?? null);
              setName(product.name);
              if (product.category) setCategory(product.category);
            }} 
            onQuickAdd={async (product) => {
              // Create default pantry item (Qty: 1, Location: Pantry)
              await createItem.mutateAsync({
                data: {
                  name: product.name,
                  category: product.category || "Uncategorized",
                  location: location.trim() || "Pantry",
                  status: "in_stock",
                  quantity: "1",
                  productId: product.id,
                }
              });
              
              // Invalidate caches
              queryClient.invalidateQueries({ queryKey: getListItemsQueryKey() });
              queryClient.invalidateQueries({ queryKey: getGetItemsSummaryQueryKey() });
              queryClient.invalidateQueries({ queryKey: getGetNeedsRestockQueryKey() });
              queryClient.invalidateQueries({ queryKey: getListCategoriesQueryKey() });
              
              toast.success(`"${product.name}" added to pantry!`);
            }}
          />

          {/* Name */}
          <div className="space-y-2">
            <Label htmlFor="name">
              Name <span className="text-destructive">*</span>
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
              Category <span className="text-destructive">*</span>
            </Label>
            <Input
              id="category"
              name="category"
              list="category-options"
              placeholder="e.g. Cooking, Snacks, Cleaning"
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              required
            />
            <datalist id="category-options">
              {categories.data?.map((c) => (
                <option key={c.category} value={c.category} />
              ))}
            </datalist>
          </div>

          {/* Location: quick picks */}
          <fieldset className="space-y-2">
            <legend className="text-sm font-medium leading-none mb-2">Where does it live?</legend>
            <div className="flex flex-wrap gap-2">
              {locationOptions.map((loc) => {
                const selected = !showOtherInput && location === loc;
                return (
                  <button
                    key={loc}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => {
                      setLocationVal(loc);
                      setOtherLocation(false);
                    }}
                    className={`min-h-9 pointer-coarse:min-h-11 px-4 rounded-full border text-sm font-medium transition-colors ${
                      selected
                        ? "bg-primary text-primary-foreground border-primary"
                        : "bg-background text-foreground border-input hover:bg-secondary"
                    }`}
                  >
                    {loc}
                  </button>
                );
              })}
              <button
                type="button"
                aria-pressed={showOtherInput}
                onClick={() => {
                  setOtherLocation(true);
                  if (locationOptions.includes(location)) setLocationVal("");
                }}
                className={`min-h-9 pointer-coarse:min-h-11 px-4 rounded-full border text-sm font-medium transition-colors ${
                  showOtherInput
                    ? "bg-primary text-primary-foreground border-primary"
                    : "bg-background text-foreground border-input hover:bg-secondary"
                }`}
              >
                Other…
              </button>
            </div>
            {showOtherInput && (
              <Input
                id="location"
                name="location"
                aria-label="Location"
                placeholder="e.g. Bathroom, Garage"
                value={location}
                onChange={(e) => setLocationVal(e.target.value)}
                autoFocus={otherLocation}
              />
            )}
          </fieldset>

          {/* Quantity + Unit */}
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-2">
              <Label htmlFor="quantity">How many?</Label>
              <Input
                id="quantity"
                name="quantity"
                type="number"
                inputMode="decimal"
                min="0"
                step="any"
                placeholder="1"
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
          </div>

          {/* More details (collapsed by default) */}
          <div className="border-t border-border/60 pt-2">
            <button
              type="button"
              onClick={() => setMoreOpen((o) => !o)}
              aria-expanded={moreOpen}
              aria-controls="more-details"
              className="w-full flex items-center justify-between min-h-11 text-sm font-medium text-foreground"
            >
              <span>
                More details
                <span className="ml-2 font-normal text-muted-foreground">
                  status, low-stock alert, expiry, notes
                </span>
              </span>
              <ChevronDown
                className={`w-4 h-4 text-muted-foreground transition-transform motion-reduce:transition-none ${moreOpen ? "rotate-180" : ""}`}
                aria-hidden="true"
              />
            </button>

            <div id="more-details" hidden={!moreOpen} className="space-y-5 pt-3">
              {/* Status */}
              <div className="space-y-2">
                <Label htmlFor="status">Status</Label>
                <Select
                  name="status"
                  value={status}
                  onValueChange={(v) => setStatus(v as StatusValue)}
                >
                  <SelectTrigger id="status">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="in_stock">In Stock</SelectItem>
                    <SelectItem value="low">Low</SelectItem>
                    <SelectItem value="out">Out</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              {/* Low-stock alert */}
              <div className="space-y-2">
                <Label htmlFor="minThreshold">Warn me when I have this many or fewer</Label>
                <Input
                  id="minThreshold"
                  name="minThreshold"
                  type="number"
                  inputMode="numeric"
                  min="0"
                  step="1"
                  placeholder="e.g. 1"
                  value={minThreshold}
                  onChange={(e) => setMinThreshold(e.target.value)}
                />
              </div>

              {/* Expiry Presets */}
              <div className="space-y-3">
                <Label className="flex items-center gap-2">
                  <Calendar className="w-4 h-4 text-muted-foreground" aria-hidden="true" />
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
            </div>
          </div>

          {/* Submit */}
          <div className="flex gap-3 py-3 sticky bottom-24 z-30 -mx-4 px-4 bg-background/95 backdrop-blur border-t border-border/60 md:static md:z-auto md:mx-0 md:px-0 md:bg-transparent md:backdrop-blur-none md:border-0 md:pt-2 md:pb-0">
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
