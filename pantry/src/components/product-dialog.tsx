import { useState } from "react";
import { CATEGORIES, suggestCategory, type Category } from "@workspace/shared";
import { Loader2 } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import type { DraftValues, ProductDraft } from "@/services/product-draft";

export interface ProductDialogProps {
  open: boolean;
  draft: ProductDraft;
  saving: boolean;
  onSave: (v: DraftValues) => void;
  onRetake?: () => void;
  onClose: () => void;
  onSnapInstead?: () => void;
}

// Stable identity per draft object, so the form remounts (and resets) for a new draft.
const draftIds = new WeakMap<ProductDraft, number>();
let nextDraftId = 1;
function draftId(d: ProductDraft): number {
  let id = draftIds.get(d);
  if (id === undefined) {
    id = nextDraftId++;
    draftIds.set(d, id);
  }
  return id;
}

export function ProductDialog(props: ProductDialogProps) {
  const { open, draft, saving, onClose } = props;
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next && !saving) onClose();
      }}
    >
      {/* The base DialogContent's slide/zoom utilities only set tw-animate's enter/exit
          variables, and they win over plain slide-* overrides; set the variables directly
          (important) so the sheet slides up from the bottom on phones and fades/zooms in
          place on larger screens. */}
      <DialogContent
        className="fixed inset-x-0 bottom-0 left-0 top-auto w-full max-w-none translate-x-0 translate-y-0 max-h-[90vh] overflow-y-auto rounded-t-2xl p-5 sm:left-[50%] sm:top-auto sm:bottom-auto sm:top-[50%] sm:max-w-md sm:translate-x-[-50%] sm:translate-y-[-50%] sm:rounded-2xl data-[state=open]:[--tw-enter-translate-x:0]! data-[state=open]:[--tw-enter-translate-y:100%]! data-[state=open]:[--tw-enter-scale:1]! data-[state=closed]:[--tw-exit-translate-x:0]! data-[state=closed]:[--tw-exit-translate-y:100%]! data-[state=closed]:[--tw-exit-scale:1]! sm:data-[state=open]:[--tw-enter-translate-y:0]! sm:data-[state=closed]:[--tw-exit-translate-y:0]! sm:data-[state=open]:[--tw-enter-scale:0.95]! sm:data-[state=closed]:[--tw-exit-scale:0.95]!"
        onInteractOutside={(e) => {
          if (saving) e.preventDefault();
        }}
        onEscapeKeyDown={(e) => {
          if (saving) e.preventDefault();
        }}
      >
        <ProductForm key={draftId(draft)} {...props} />
      </DialogContent>
    </Dialog>
  );
}

function ProductForm({ draft, saving, onSave, onRetake, onClose, onSnapInstead }: ProductDialogProps) {
  const [name, setName] = useState(draft.name);
  const [brand, setBrand] = useState(draft.brand);
  const [size, setSize] = useState(draft.size);
  const [category, setCategory] = useState<Category>(draft.category);
  const [categoryTouched, setCategoryTouched] = useState(false);
  const [quantity, setQuantity] = useState("1");
  const [location, setLocation] = useState("Pantry");

  const canSave = !saving && name.trim().length > 0;

  function handleNameChange(next: string) {
    setName(next);
    if (!categoryTouched) {
      const suggested = suggestCategory(next);
      if (suggested) setCategory(suggested);
    }
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (saving || name.trim().length === 0) return;
    onSave({ ...draft, name, brand, size, category, quantity, location });
  }

  return (
    <form onSubmit={handleSubmit} className="grid gap-4">
      <DialogHeader>
        <DialogTitle>Add to pantry</DialogTitle>
        <DialogDescription>Check the details, then save.</DialogDescription>
      </DialogHeader>

      {draft.previewUrl && (
        <img
          src={draft.previewUrl}
          alt="Photo of the product"
          className="max-h-[120px] w-auto max-w-full rounded-xl object-cover"
        />
      )}
      {draft.notice && <p className="text-xs text-amber-600 dark:text-amber-400">{draft.notice}</p>}

      <div className="grid gap-1.5">
        <Label htmlFor="pd-name">Name</Label>
        <Input
          id="pd-name"
          value={name}
          onChange={(e) => handleNameChange(e.target.value)}
          required
          autoFocus
          disabled={saving}
        />
      </div>

      <div className="grid grid-cols-2 gap-3">
        <div className="grid gap-1.5">
          <Label htmlFor="pd-brand">Brand</Label>
          <Input id="pd-brand" value={brand} onChange={(e) => setBrand(e.target.value)} disabled={saving} />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="pd-size">Size</Label>
          <Input id="pd-size" value={size} onChange={(e) => setSize(e.target.value)} disabled={saving} />
        </div>
      </div>

      <div className="grid gap-1.5">
        <Label htmlFor="pd-category">Category</Label>
        <Select
          value={category}
          onValueChange={(v) => {
            setCategory(v as Category);
            setCategoryTouched(true);
          }}
          disabled={saving}
        >
          <SelectTrigger id="pd-category">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {CATEGORIES.map((c) => (
              <SelectItem key={c} value={c}>
                {c}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <div className="grid gap-1.5">
          <Label htmlFor="pd-quantity">Quantity</Label>
          <Input id="pd-quantity" value={quantity} onChange={(e) => setQuantity(e.target.value)} disabled={saving} />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="pd-location">Location</Label>
          <Input id="pd-location" value={location} onChange={(e) => setLocation(e.target.value)} disabled={saving} />
        </div>
      </div>

      <div className="grid gap-2">
        <Button type="submit" className="w-full rounded-xl" disabled={!canSave}>
          {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
          Save to pantry
        </Button>
        {onSnapInstead && (
          <Button type="button" variant="secondary" className="w-full rounded-xl" onClick={onSnapInstead} disabled={saving}>
            Snap product to fill this in
          </Button>
        )}
        <div className="flex gap-2">
          {onRetake && (
            <Button type="button" variant="outline" className="flex-1 rounded-xl" onClick={onRetake} disabled={saving}>
              Retake
            </Button>
          )}
          <Button type="button" variant="ghost" className="flex-1 rounded-xl text-muted-foreground" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
        </div>
      </div>
    </form>
  );
}
