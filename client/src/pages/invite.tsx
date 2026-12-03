import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Link, useLocation } from "wouter";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card } from "@/components/ui/card";
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import { useToast } from "@/hooks/use-toast";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { Loader2, ArrowLeft, UserPlus, Send, Users, User } from "lucide-react";

const inviteSchema = z.object({
  name: z.string().min(1, "Name is required"),
  mobile: z.string().min(10, "Valid mobile number required"),
});

type InviteData = z.infer<typeof inviteSchema>;

type Subscription = {
  id: string;
  status: string;
  plan: string;
  payerType: string;
};

type FamilyInvitesData = {
  invites: { id: string; status: string }[];
  slotsUsed: number;
  slotsRemaining: number;
  maxSlots: number;
};

export default function InvitePage() {
  const [, setLocation] = useLocation();
  const { toast } = useToast();
  const [inviteType, setInviteType] = useState<"family" | "friend" | null>(null);

  const { data: subscription } = useQuery<Subscription | null>({
    queryKey: ["/api/subscription"],
  });

  // A sponsored member's own row is also plan FAMILY, so without the payer
  // check they were offered four free slots on somebody else's subscription.
  const isFamilyPlan = subscription?.plan === "FAMILY" && subscription?.payerType === "SELF";

  const { data: familyInvites } = useQuery<FamilyInvitesData>({
    queryKey: ["/api/family/invites"],
    enabled: isFamilyPlan,
  });

  const form = useForm<InviteData>({
    resolver: zodResolver(inviteSchema),
    defaultValues: {
      name: "",
      mobile: "",
    },
  });

  const inviteMutation = useMutation({
    mutationFn: async (data: InviteData) => {
      const res = await apiRequest("POST", "/api/invites", data);
      return res.json();
    },
    onSuccess: (response: { matched?: boolean; reminderSent?: boolean; pendingApproval?: boolean; message?: string; smsSent?: boolean; matchedUser?: { firstName: string; lastName: string } }) => {
      if (response.reminderSent) {
        toast({
          title: "Reminder sent!",
          description: `${response.matchedUser?.firstName || 'They'} will receive another notification to accept.`,
        });
      } else if (response.pendingApproval) {
        toast({
          title: "Connection request sent!",
          description: `${response.matchedUser?.firstName || 'Your contact'} will be notified to accept.`,
        });
      } else if (response.matched) {
        toast({
          title: "Connected!",
          description: `You're now connected with ${response.matchedUser?.firstName || 'your contact'}.`,
        });
      } else {
        toast({
          title: response.smsSent ? "Invite SMS sent!" : "Invite created",
          description: response.message || "They'll be connected when they register.",
        });
      }
      queryClient.invalidateQueries({ queryKey: ["/api/invites/pending"] });
      queryClient.invalidateQueries({ queryKey: ["/api/connections"] });
      queryClient.invalidateQueries({ queryKey: ["/api/connections/sent"] });
      setLocation("/connections");
    },
    onError: (error: Error) => {
      toast({
        title: "Couldn't send invite",
        description: error.message || "Please try again.",
        variant: "destructive",
      });
    },
  });

  const familyInviteMutation = useMutation({
    mutationFn: async (data: InviteData) => {
      const res = await apiRequest("POST", "/api/family/invites", { name: data.name, mobile: data.mobile });
      if (!res.ok) {
        const errData = await res.json();
        throw new Error(errData.error || "Failed to send invite");
      }
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/family/invites"] });
      queryClient.invalidateQueries({ queryKey: ["/api/invites/pending"] });
      queryClient.invalidateQueries({ queryKey: ["/api/connections"] });
      queryClient.invalidateQueries({ queryKey: ["/api/connections/sent"] });
      toast({
        title: "Family invite sent!",
        description: "They'll receive a text message to join your plan for free.",
      });
      setLocation("/connections");
    },
    onError: (error: Error) => {
      toast({
        title: "Couldn't send invite",
        description: error.message || "Please try again.",
        variant: "destructive",
      });
    },
  });

  const onSubmit = (data: InviteData) => {
    if (inviteType === "family") {
      familyInviteMutation.mutate(data);
    } else {
      inviteMutation.mutate(data);
    }
  };

  const isPending = inviteMutation.isPending || familyInviteMutation.isPending;
  const slotsRemaining = familyInvites?.slotsRemaining ?? 0;
  const canAddFamily = isFamilyPlan && slotsRemaining > 0;

  const renderTypeSelection = () => (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground text-center mb-6">
        Choose how you'd like to invite someone
      </p>

      <Card
        className={`p-4 cursor-pointer hover-elevate active-elevate-2 ${canAddFamily ? '' : 'opacity-50'}`}
        onClick={() => canAddFamily && setInviteType("family")}
        data-testid="option-family-member"
      >
        <div className="flex items-center gap-4">
          <div className="w-12 h-12 rounded-full bg-primary/10 flex items-center justify-center">
            <Users className="w-6 h-6 text-primary" />
          </div>
          <div className="flex-1">
            <h3 className="font-semibold text-foreground">Add Family Member</h3>
            <p className="text-sm text-muted-foreground">
              {canAddFamily 
                ? `Included in your plan (${slotsRemaining} slots left)` 
                : "No family slots remaining"}
            </p>
          </div>
        </div>
      </Card>

      <Card
        className="p-4 cursor-pointer hover-elevate active-elevate-2"
        onClick={() => setInviteType("friend")}
        data-testid="option-invite-friend"
      >
        <div className="flex items-center gap-4">
          <div className="w-12 h-12 rounded-full bg-muted flex items-center justify-center">
            <User className="w-6 h-6 text-muted-foreground" />
          </div>
          <div className="flex-1">
            <h3 className="font-semibold text-foreground">Invite a Friend</h3>
            <p className="text-sm text-muted-foreground">
              They'll need their own subscription
            </p>
          </div>
        </div>
      </Card>
    </div>
  );

  const renderInviteForm = () => (
    <>
      <div className="flex items-center gap-4 mb-8">
        <div className={`w-16 h-16 rounded-full flex items-center justify-center ${inviteType === "family" ? "bg-primary/10" : "bg-muted"}`}>
          {inviteType === "family" ? (
            <Users className="w-8 h-8 text-primary" />
          ) : (
            <UserPlus className="w-8 h-8 text-muted-foreground" />
          )}
        </div>
        <div>
          <h2 className="font-semibold text-foreground">
            {inviteType === "family" ? "Add a family member" : "Invite a friend"}
          </h2>
          <p className="text-sm text-muted-foreground">
            {inviteType === "family" 
              ? "They'll join your plan for free" 
              : "They'll need their own subscription"}
          </p>
        </div>
      </div>

      <Form {...form}>
        <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-6">
          <FormField
            control={form.control}
            name="name"
            render={({ field }) => (
              <FormItem>
                <FormLabel>Their name</FormLabel>
                <FormControl>
                  <Input
                    {...field}
                    placeholder="e.g. Mum, John, Sarah"
                    className="h-12"
                    data-testid="input-invite-name"
                  />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />

          <FormField
            control={form.control}
            name="mobile"
            render={({ field }) => (
              <FormItem>
                <FormLabel>Their mobile number</FormLabel>
                <FormControl>
                  <Input
                    {...field}
                    type="tel"
                    inputMode="numeric"
                    placeholder="07700 900000"
                    className="h-12"
                    data-testid="input-invite-mobile"
                  />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />

          <Button
            type="submit"
            className="w-full h-12"
            disabled={isPending}
            data-testid="button-send-invite"
          >
            {isPending ? (
              <>
                <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                Sending...
              </>
            ) : (
              <>
                <Send className="w-4 h-4 mr-2" />
                Send invite
              </>
            )}
          </Button>
        </form>
      </Form>

      <p className="text-xs text-center text-muted-foreground mt-8">
        They'll receive an SMS with a link to {inviteType === "family" ? "join your plan" : "create their account"}.
      </p>

      {isFamilyPlan && (
        <Button
          variant="ghost"
          className="w-full mt-4"
          onClick={() => {
            setInviteType(null);
            form.reset();
          }}
          data-testid="button-change-type"
        >
          Change invite type
        </Button>
      )}
    </>
  );

  return (
    <div className="min-h-screen bg-background flex flex-col p-4">
      <div className="flex items-center gap-4 mb-8">
        <Link href="/connections">
          <Button size="icon" variant="ghost" data-testid="button-back">
            <ArrowLeft className="w-5 h-5" />
          </Button>
        </Link>
        <h1 className="text-xl font-headline font-bold text-foreground">Invite someone</h1>
      </div>

      <div className="flex-1 max-w-sm mx-auto w-full">
        {isFamilyPlan && !inviteType ? (
          renderTypeSelection()
        ) : (
          renderInviteForm()
        )}
      </div>
    </div>
  );
}
