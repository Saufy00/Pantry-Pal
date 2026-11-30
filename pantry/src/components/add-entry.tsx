import { useImperativeHandle, useRef, type ReactNode, type Ref } from "react";
import { Loader2, PencilLine } from "lucide-react";
import { Button } from "@/components/ui/button";

export type PhotoSource = "camera" | "gallery";

export interface AddEntryHandle {
  /** Opens the native camera (or the gallery) picker, e.g. for "Snap next" or "Retake". */
  openPicker: (source: PhotoSource) => void;
}

export interface AddEntryProps {
  onPhoto: (file: File, source: PhotoSource) => void;
  onType: () => void;
  busy: boolean;
  /** The barcode scanner entry (the existing ScannerFlow), rendered after the photo options. */
  scanSlot: ReactNode;
  ref?: Ref<AddEntryHandle>;
}

export function AddEntry({ onPhoto, onType, busy, scanSlot, ref }: AddEntryProps) {
  const cameraInput = useRef<HTMLInputElement>(null);
  const galleryInput = useRef<HTMLInputElement>(null);

  useImperativeHandle(ref, () => ({
    openPicker: (source) => (source === "camera" ? cameraInput : galleryInput).current?.click(),
  }));

  function handleChange(source: PhotoSource) {
    return (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      // Reset so picking the same photo again still fires a change event.
      e.target.value = "";
      if (!file) return; // picker cancelled
      onPhoto(file, source);
    };
  }

  return (
    <div className="grid gap-3">
      <input
        ref={cameraInput}
        type="file"
        accept="image/*"
        capture="environment"
        className="sr-only"
        tabIndex={-1}
        aria-label="Take a photo of the product"
        data-testid="snap-camera-input"
        onChange={handleChange("camera")}
      />
      <input
        ref={galleryInput}
        type="file"
        accept="image/*"
        className="sr-only"
        tabIndex={-1}
        aria-label="Choose a photo of the product"
        data-testid="snap-gallery-input"
        onChange={handleChange("gallery")}
      />

      <div className="grid gap-1.5">
        <Button
          type="button"
          size="lg"
          className="w-full h-auto py-5 rounded-xl text-base font-semibold gap-2"
          disabled={busy}
          onClick={() => cameraInput.current?.click()}
        >
          {busy ? (
            <>
              <Loader2 className="w-5 h-5 animate-spin" /> Reading label…
            </>
          ) : (
            <>📸 Snap product</>
          )}
        </Button>
        <button
          type="button"
          className="mx-auto text-sm text-muted-foreground underline underline-offset-4 hover:text-foreground disabled:opacity-50 disabled:pointer-events-none"
          disabled={busy}
          onClick={() => galleryInput.current?.click()}
        >
          or choose from photos
        </button>
      </div>

      {scanSlot}

      <Button
        type="button"
        variant="secondary"
        className="w-full rounded-xl gap-2"
        disabled={busy}
        onClick={onType}
      >
        <PencilLine className="w-4 h-4" /> Type it
      </Button>
    </div>
  );
}
