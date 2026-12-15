import { Camera, Keyboard, Search } from "lucide-react";

export function ScannerAlternatives({ onManualEntry, onSearchProduct, onTakePhoto }: {
  onManualEntry: () => void;
  onSearchProduct?: (() => void) | undefined;
  onTakePhoto?: (() => void) | undefined;
}) {
  const buttonClass = "pointer-events-auto inline-flex min-h-11 items-center justify-center gap-2 rounded-full border border-current/20 px-4 py-2 text-sm font-semibold";
  return (
    <div className="flex w-full flex-col gap-2">
      <button type="button" onClick={onManualEntry} className={buttonClass}>
        <Keyboard className="h-4 w-4" /> Type barcode instead
      </button>
      {onSearchProduct && <button type="button" onClick={onSearchProduct} className={buttonClass}>
        <Search className="h-4 w-4" /> Search product
      </button>}
      {onTakePhoto && <button type="button" onClick={onTakePhoto} className={buttonClass}>
        <Camera className="h-4 w-4" /> Take photo
      </button>}
    </div>
  );
}