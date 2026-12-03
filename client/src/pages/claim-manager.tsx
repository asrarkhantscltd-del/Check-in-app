import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocation, useRoute } from "wouter";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { useToast } from "@/hooks/use-toast";
import { useAuth } from "@/lib/auth-context";
import { apiRequest } from "@/lib/queryClient";
import { Loader2, AlertCircle, LayoutDashboard } from "lucide-react";
import { Logo } from "@/components/logo";

interface ManagerInviteDetails {
  communityName: string | null;
  communityDescription: string | null;
  expiresAt: string | null;
}

export default function ClaimManagerPage() {
  const [, params] = useRoute("/claim-manager/:token");
  const [, setLocation] = useLocation();
  const { isAuthenticated } = useAuth();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const token = params?.token;

  const { data: invite, isLoading, error } = useQuery<ManagerInviteDetails>({
    queryKey: [`/api/claim-manager/${token}`],
    enabled: !!token,
    retry: false,
  });

  const claimMutation = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("POST", `/api/claim-manager/${token}`);
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/communities"] });
      toast({
        title: "You're now a manager",
        description: `You can manage ${invite?.communityName ?? "this community"} from your communities.`,
      });
      setLocation("/communities");
    },
    onError: (err: Error) => {
      toast({ title: "Couldn't claim this invite", description: err.message, variant: "destructive" });
    },
  });

  if (isLoading) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center p-4">
        <div className="text-center">
          <Loader2 className="w-8 h-8 animate-spin mx-auto text-primary" />
          <p className="mt-4 text-muted-foreground">Loading your invitation...</p>
        </div>
      </div>
    );
  }

  if (error || !invite) {
    return (
      <div className="min-h-screen bg-background flex flex-col items-center justify-center p-4">
        <div className="text-center max-w-sm">
          <div className="w-16 h-16 rounded-full bg-muted flex items-center justify-center mx-auto mb-4">
            <AlertCircle className="w-8 h-8 text-muted-foreground" />
          </div>
          <h1 className="text-xl font-headline font-bold text-foreground mb-2">Invitation not found</h1>
          <p className="text-muted-foreground mb-6">
            This manager invite may have expired or already been claimed. Ask whoever sent it for a
            new one.
          </p>
          <Button onClick={() => setLocation("/check-in")} data-testid="button-back-home">
            Go to Check-In
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-background flex flex-col p-4">
      <div className="flex-1 flex flex-col items-center justify-center max-w-sm mx-auto w-full">
        <div className="text-center mb-8">
          <div className="flex justify-center mb-6">
            <Logo size="sm" />
          </div>
          <h1 className="text-2xl font-headline font-bold text-foreground mb-2">Manage a community</h1>
          <p className="text-muted-foreground">
            You've been asked to help run {invite.communityName ?? "a community"} on Check-In
          </p>
        </div>

        <Card className="w-full mb-8">
          <CardContent className="pt-6">
            <div className="flex flex-col items-center text-center">
              <h2 className="text-lg font-headline font-bold text-foreground mb-1">
                {invite.communityName ?? "Community"}
              </h2>
              {invite.communityDescription && (
                <p className="text-sm text-muted-foreground mb-4">{invite.communityDescription}</p>
              )}
              <div className="bg-muted/50 rounded-lg p-4 w-full">
                <p className="text-sm text-foreground">
                  As a manager you'll be able to see how members are doing, invite people in, and
                  look after the community's settings.
                </p>
              </div>
            </div>
          </CardContent>
        </Card>

        <div className="w-full space-y-4">
          {isAuthenticated ? (
            <Button
              className="w-full h-12"
              onClick={() => claimMutation.mutate()}
              disabled={claimMutation.isPending}
              data-testid="button-claim-manager"
            >
              {claimMutation.isPending ? (
                <Loader2 className="w-4 h-4 mr-2 animate-spin" />
              ) : (
                <LayoutDashboard className="w-4 h-4 mr-2" />
              )}
              Become a manager
            </Button>
          ) : (
            <>
              <Button
                className="w-full h-12"
                onClick={() => setLocation(`/login?next=/claim-manager/${token}`)}
                data-testid="button-login-to-claim"
              >
                Log in to accept
              </Button>
              <p className="text-sm text-muted-foreground text-center">
                Sign in with the number this invite was sent to.
              </p>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
