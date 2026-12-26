import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog";

export function RecallApplicabilityControl({ productId, source, sourceId, notApplicable = false, onSaved }: {
  productId: string;
  source: string;
  sourceId: string;
  notApplicable?: boolean;
  onSaved: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const queryClient = useQueryClient();
  const mutation = useMutation({
    mutationFn: async () => {
      const { error } = await supabase.rpc("set_product_recall_applicability", {
        p_product_id: productId, p_source: source, p_source_id: sourceId,
        p_not_applicable: !notApplicable,
      });
      if (error) throw error;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["products"] });
      void queryClient.invalidateQueries({ queryKey: ["recall-radar"] });
      void queryClient.invalidateQueries({ queryKey: ["alerts"] });
      setOpen(false);
      toast.success(notApplicable ? "Recall warning restored" : "This recall marked as not applicable — product kept saved");
      onSaved();
    },
    onError: () => toast.error("Couldn't save your confirmation. Please reopen the product and try again."),
  });
  return <>
    <Button type="button" variant="outline" className="min-h-11 h-auto whitespace-normal rounded-full text-xs" onClick={() => { setConfirmed(false); setOpen(true); }}>
      {notApplicable ? "Restore recall warning" : "This recall doesn't apply to my product"}
    </Button>
    <Dialog open={open} onOpenChange={(value) => { if (!mutation.isPending) setOpen(value); }}>
      <DialogContent className="max-w-sm rounded-3xl">
        <DialogHeader>
          <DialogTitle>{notApplicable ? "Restore this warning?" : "Confirm this recall doesn't apply"}</DialogTitle>
          <DialogDescription>
            {notApplicable ? "This notice will appear again on your product and in Alerts." : "Read the official notice and compare your exact model, batch/lot, or manufacturing dates. An older recall can still affect a hand-me-down or secondhand item — age alone isn't a reason to remove it."}
          </DialogDescription>
        </DialogHeader>
        {!notApplicable && <label className="flex items-start gap-3 font-body text-sm">
          <input type="checkbox" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} className="mt-1 h-5 w-5 shrink-0" />
          I've checked the official notice and my product's details and confirmed this recall does not apply to my item.
        </label>}
        <p className="font-body text-xs text-muted-foreground">Your product stays saved. Only this notice is hidden; other recalls still appear. You can review this notice and restore its warning from the product's details.</p>
        <DialogFooter>
          <Button variant="ghost" disabled={mutation.isPending} onClick={() => setOpen(false)}>Cancel</Button>
          <Button disabled={mutation.isPending || (!notApplicable && !confirmed)} onClick={() => mutation.mutate()} className="h-auto min-h-11 whitespace-normal rounded-full">
            {mutation.isPending ? "Saving…" : notApplicable ? "Restore warning" : "Confirm — remove this warning"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  </>;
}