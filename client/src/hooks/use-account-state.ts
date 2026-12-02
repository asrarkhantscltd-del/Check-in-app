import { useQuery } from "@tanstack/react-query";
import { useAuth } from "@/lib/auth-context";
import type { AccountState } from "@shared/schema";

interface AccountStateResponse {
  state: AccountState;
  features: {
    canCheckIn: boolean;
    canConnect: boolean;
    canViewFeed: boolean;
    canSendInvites: boolean;
    canCreateAlertSubscriptions: boolean;
    showUpgradeBanner: boolean;
    showTrialBanner: boolean;
  };
  subscription: {
    status: string;
    plan: string;
    trialEndAt: string | null;
    payerType: string;
  } | null;
}

export function useAccountState() {
  const { user } = useAuth();

  const { data, isLoading, isError } = useQuery<AccountStateResponse>({
    queryKey: ["/api/account-state"],
    enabled: !!user,
    staleTime: 1000 * 60 * 5, // Cache for 5 minutes
    retry: 2, // tolerate a transient/cold-start blip before giving up
  });

  // Whether we have a definitive answer yet. Until this is true, callers must
  // NOT treat the user as having no plan. Treating "still loading" as "no plan"
  // is what wrongly bounced active users to the Choose-a-plan screen.
  const isResolved = data !== undefined || isError;

  return {
    // undefined until resolved, so gating code can tell "no plan" apart from
    // "we don't know yet".
    state: data?.state,
    isResolved,
    // Undefined until we have a definitive answer, so callers can't mistake the
    // loading/error state for a locked-out (no-plan) account. Gate on isResolved
    // before reading these.
    features: data?.features,
    subscription: data?.subscription ?? null,
    isLoading,
  };
}
