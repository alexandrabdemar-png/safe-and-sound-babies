import { useRef, useState } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Camera } from "lucide-react";
import { BarcodeScannerView } from "@/components/BarcodeScannerView";

interface Props {
  open: boolean;
  onClose: () => void;
  onDetected: (barcode: string) => void;
  /**
   * id of the text field to focus when the parent gives up scanning and
   * chooses to type the name. When set, a "Type the name instead" prompt
   * appears if nothing scans within a few seconds.
   */
  manualEntryFieldId?: string;
}

export function BarcodeScanner({ open, onClose, onDetected, manualEntryFieldId }: Props) {
  const [error, setError] = useState<string | null>(null);
  const manualEntryRef = useRef(false);

  function handleManualEntry() {
    manualEntryRef.current = true;
    onClose();
  }

  function handleDetected(code: string) {
    onDetected(code);
    onClose();
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (!o) onClose();
      }}
    >
      <DialogContent
        className="sm:max-w-md"
        onCloseAutoFocus={(e) => {
          if (!manualEntryRef.current || !manualEntryFieldId) return;
          manualEntryRef.current = false;
          // Send focus to the name field instead of back to the Scan button.
          e.preventDefault();
          const field = document.getElementById(manualEntryFieldId);
          field?.focus();
          field?.scrollIntoView({ block: "center", behavior: "smooth" });
        }}
      >
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Camera className="h-4 w-4" /> Scan barcode
          </DialogTitle>
        </DialogHeader>
        <div className="relative aspect-square w-full overflow-hidden rounded-2xl bg-black">
          {open && (
            <BarcodeScannerView
              onDetected={handleDetected}
              onError={setError}
              onCancel={onClose}
              onManualEntry={manualEntryFieldId ? handleManualEntry : undefined}
              className="relative h-full w-full"
            />
          )}
          <div className="pointer-events-none absolute inset-x-8 top-1/2 h-px -translate-y-1/2 bg-primary/80" />
        </div>
        {error && (
          <p className="text-sm text-destructive">
            {error}. Check camera permissions and try again.
          </p>
        )}
        <p className="text-xs text-muted-foreground text-center">
          Point the camera at the product barcode (the UPC under the stripes).
        </p>
        <Button variant="outline" onClick={onClose}>
          Cancel
        </Button>
      </DialogContent>
    </Dialog>
  );
}
