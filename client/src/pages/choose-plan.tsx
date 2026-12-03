import { useState, useEffect } from "react";
import { useLocation } from "wouter";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";
import { useAuth } from "@/lib/auth-context";
import { useAccountState } from "@/hooks/use-account-state";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { Logo } from "@/components/logo";
import { CheckCircle2, Users, User, Loader2, RefreshCw, Smartphone } from "lucide-react";
import { isNativePlatform } from "@/lib/capacitor";
import {
  getPlans,
  purchasePlan,
  restorePurchases,
  type DisplayPlan,
  type PlanKey,
} from "@/lib/revenuecat";

export default function ChoosePlanPage() {
  const [, setLocation] = useLocation();
  const { user } = useAuth();
  const { state: accountState } = useAccountState();
  const { toast } = useToast();

  const isInactive = accountState === "INACTIVE";

  // ---- Web: purchasing happens only in the mobile app ----------------------
  if (!isNativePlatform()) {
    return (
      <div className="min-h-screen bg-background flex flex-col p-4">
        <div className="flex-1 flex flex-col items-center justify-center max-w-md mx-auto w-full">
          <div className="text-center mb-8">
            <div className="flex justify-center mb-6">
              <Logo size="md" />
            </div>
            <h1 className="text-2xl font-headline font-bold text-foreground mb-2">
              {isInactive ? "Your plan is no longer active" : "Subscribe in the app"}
            </h1>
            <p className="text-muted-foreground">
              Check-In subscriptions are now managed through the iPhone and Android app.
              Download Check-In, sign in, and choose your plan there. Then come back and
              sign in here whenever you like.
            </p>
          </div>
          <div className="w-full space-y-4">
            <Button
              variant="outline"
              className="w-full h-12 text-base"
              onClick={() => setLocation("/settings")}
              data-testid="button-back-to-settings"
            >
              Back to settings
            </Button>
          </div>
        </div>
      </div>
    );
  }

  return <NativeChoosePlan isInactive={isInactive} userId={user?.id} onDone={() => setLocation("/check-in")} onBack={() => setLocation("/settings")} toast={toast} />;
}

function NativeChoosePlan({
  isInactive,
  userId,
  onDone,
  onBack,
  toast,
}: {
  isInactive: boolean;
  userId?: string;
  onDone: () => void;
  onBack: () => void;
  toast: ReturnType<typeof useToast>["toast"];
}) {
  const [plans, setPlans] = useState<DisplayPlan[]>([]);
  const [loadingPlans, setLoadingPlans] = useState(true);
  const [selected, setSelected] = useState<PlanKey>("INDIVIDUAL");
  const [purchasing, setPurchasing] = useState(false);
  const [restoring, setRestoring] = useState(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setLoadingPlans(true);
      const p = await getPlans();
      if (cancelled) return;
      setPlans(p);
      if (p.length && !p.some(x => x.planKey === selected)) {
        setSelected(p[0].planKey);
      }
      setLoadingPlans(false);
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Confirm the entitlement with our server (never trust the client) and unlock.
  async function syncAndFinish(successTitle: string) {
    try {
      await apiRequest("POST", "/api/revenuecat/sync", {});
    } catch {
      // The webhook will reconcile shortly even if this call fails.
    }
    await queryClient.invalidateQueries({ queryKey: ["/api/account-state"] });
    toast({ title: successTitle });
    onDone();
  }

  async function handleSubscribe() {
    if (!userId) {
      toast({ title: "Please sign in", variant: "destructive" });
      return;
    }
    const plan = plans.find(p => p.planKey === selected);
    if (!plan) return;

    setPurchasing(true);
    try {
      const outcome = await purchasePlan(plan.aPackage);
      if (outcome.cancelled) return;
      if (!outcome.success) {
        toast({
          title: "Purchase didn't complete",
          description: outcome.error || "Please try again.",
          variant: "destructive",
        });
        return;
      }
      await syncAndFinish("You're all set");
    } finally {
      setPurchasing(false);
    }
  }

  async function handleRestore() {
    setRestoring(true);
    try {
      const outcome = await restorePurchases();
      if (outcome.entitled) {
        await syncAndFinish("Subscription restored");
      } else {
        toast({
          title: "Nothing to restore",
          description: "We couldn't find an active subscription for this store account.",
        });
      }
    } finally {
      setRestoring(false);
    }
  }

  const busy = purchasing || restoring;

  return (
    <div className="min-h-screen bg-background flex flex-col p-4">
      <div className="flex-1 flex flex-col items-center justify-center max-w-md mx-auto w-full">
        <div className="text-center mb-8">
          <div className="flex justify-center mb-6">
            <Logo size="md" />
          </div>
          <h1 className="text-2xl font-headline font-bold text-foreground mb-2">
            {isInactive ? "Your plan is no longer active" : "Choose your plan"}
          </h1>
          <p className="text-muted-foreground">
            Start with a 7-day free trial. Cancel anytime.
          </p>
        </div>

        {loadingPlans ? (
          <div className="flex flex-col items-center gap-3 py-12">
            <Loader2 className="w-6 h-6 animate-spin text-muted-foreground" />
            <p className="text-sm text-muted-foreground">Loading plans...</p>
          </div>
        ) : plans.length === 0 ? (
          <div className="w-full space-y-4">
            <div className="bg-muted/50 rounded-lg p-4 flex items-start gap-3">
              <Smartphone className="w-5 h-5 text-muted-foreground shrink-0 mt-0.5" />
              <p className="text-sm text-muted-foreground">
                Plans aren't available right now. Please check your connection and try again in a moment.
              </p>
            </div>
            <Button variant="outline" className="w-full h-12" onClick={handleRestore} disabled={restoring} data-testid="button-restore">
              {restoring ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <RefreshCw className="w-4 h-4 mr-2" />}
              Restore purchases
            </Button>
            <Button variant="ghost" className="w-full h-12" onClick={onBack}>
              Back to settings
            </Button>
          </div>
        ) : (
          <>
            <div className="w-full space-y-4 mb-8">
              {plans.map(plan => {
                const isSel = selected === plan.planKey;
                const isFamily = plan.planKey === "FAMILY";
                const Icon = isFamily ? Users : User;
                return (
                  <button
                    key={plan.planKey}
                    type="button"
                    onClick={() => setSelected(plan.planKey)}
                    className={`w-full p-5 rounded-xl border-2 text-left transition-all ${
                      isSel ? "border-primary bg-primary/5 shadow-md" : "border-muted hover-elevate"
                    }`}
                    data-testid={`button-plan-${plan.planKey.toLowerCase()}`}
                  >
                    <div className="flex items-start gap-4">
                      <div className={`p-3 rounded-full ${isSel ? "bg-primary/10" : "bg-muted"}`}>
                        <Icon className={`w-6 h-6 ${isSel ? "text-primary" : "text-muted-foreground"}`} />
                      </div>
                      <div className="flex-1">
                        <div className="flex justify-between items-start">
                          <div>
                            <h3 className="font-semibold text-lg text-foreground">
                              {isFamily ? "Family" : "Personal"}
                            </h3>
                            <p className="text-sm text-muted-foreground mt-1">
                              {isFamily ? "For you + up to 4 family members" : "For individual use"}
                            </p>
                          </div>
                          <div className="text-right">
                            <span className="text-2xl font-bold text-foreground">{plan.priceString}</span>
                            <span className="text-sm text-muted-foreground">/year</span>
                          </div>
                        </div>
                        {isSel && (
                          <div className="mt-3 flex items-center gap-2 text-primary text-sm font-medium">
                            <CheckCircle2 className="w-4 h-4" />
                            Selected
                          </div>
                        )}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>

            <div className="w-full space-y-4">
              <Button
                onClick={handleSubscribe}
                disabled={busy}
                className="w-full h-12 text-base"
                data-testid="button-subscribe"
              >
                {purchasing ? (
                  <>
                    <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                    Starting subscription...
                  </>
                ) : (
                  "Start free trial"
                )}
              </Button>

              <Button
                variant="ghost"
                onClick={handleRestore}
                disabled={busy}
                className="w-full h-11 text-sm"
                data-testid="button-restore"
              >
                {restoring ? (
                  <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                ) : (
                  <RefreshCw className="w-4 h-4 mr-2" />
                )}
                Restore purchases
              </Button>

              <div className="bg-muted/50 rounded-lg p-4">
                <p className="text-xs text-muted-foreground text-center">
                  7 days free, then your plan renews yearly. Cancel anytime in the{" "}
                  {isNativePlatform() ? "store" : "app store"} before the trial ends and you won't be charged.
                </p>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
