import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Sparkles } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { settleWithin } from "@/lib/promiseTimeout";
import { shouldShowWelcomeOverview } from "@/lib/welcomeOverview";
import { markBackgroundRequest } from "@/lib/backgroundRequest";
import { WelcomeIntroModal } from "@/components/WelcomeIntroModal";
import { Button } from "@/components/ui/button";

export function HomeFeatureOverview({ userId, ready }: { userId: string; ready: boolean }) {
  const [replay, setReplay] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  const queryClient = useQueryClient();
  const queryKey = ["welcome-overview", userId];
  const profile = useQuery({
    queryKey,
    queryFn: async ({ signal }) => {
      const { data, error } = await settleWithin(
        Promise.resolve(supabase.from("profiles").select("intro_seen_at").eq("user_id", userId)
          .abortSignal(markBackgroundRequest(signal)).maybeSingle()),
        10000,
        "Welcome overview",
      );
      if (error) throw error;
      return data;
    },
    staleTime: Infinity,
    retry: false,
  });
  const saveSeen = useMutation({
    mutationFn: async () => {
      const { data, error } = await settleWithin(
        Promise.resolve(supabase.from("profiles").update({ intro_seen_at: new Date().toISOString() })
          .eq("user_id", userId).select("intro_seen_at").single()),
        10000,
        "Save welcome overview",
      );
      if (error) throw error;
      return data;
    },
    onSuccess: (data) => { queryClient.setQueryData(queryKey, data); },
    onError: () => { toast.info("Couldn't remember that you've seen the overview. It may appear again next time."); },
  });
  const automatic = shouldShowWelcomeOverview(ready, profile.data, dismissed);

  function dismiss() {
    setReplay(false);
    setDismissed(true);
    if (profile.data && profile.data.intro_seen_at === null && !saveSeen.isPending) saveSeen.mutate();
  }

  return (
    <>
      <Button variant="ghost" className="mt-2 min-h-11 rounded-full text-primary" onClick={() => setReplay(true)}>
        <Sparkles className="mr-2 h-4 w-4" /> Explore app features
      </Button>
      <WelcomeIntroModal open={replay || automatic} onDismiss={dismiss} />
    </>
  );
}