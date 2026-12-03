import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { 
  Users, 
  Activity, 
  DollarSign, 
  TrendingUp,
  Trash2,
  Loader2,
  LogOut,
  BarChart3,
  X,
  Phone,
  Mail,
  Globe,
  Calendar,
  Shield,
  CheckCircle2,
  XCircle,
  Building2,
  Plus,
  Copy,
  UserPlus,
  UserCheck,
  MessageSquare,
  AlertCircle,
  Tag,
  RefreshCw,
  CloudOff,
  AlertTriangle,
  Pencil,
  Download,
  Search,
  KeyRound,
  PlayCircle
} from "lucide-react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useAuth } from "@/lib/auth-context";
import { useLocation } from "wouter";
import { useToast } from "@/hooks/use-toast";
import { apiRequest } from "@/lib/queryClient";
import { format } from "date-fns";
import type { User, CheckIn, Subscription, NotificationRule, MessageTemplate } from "@shared/schema";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { Checkbox } from "@/components/ui/checkbox";

interface AdminStats {
  totalUsers: number;
  activeUsers: number;
  totalCheckIns: number;
  trialSubscriptions: number;
  activeSubscriptions: number;
  checkInBreakdown: { green: number; amber: number; red: number };
  estimatedMonthlyRevenue: number;
  estimatedAnnualRevenue: number;
  revenueByPlan: { plan: string; count: number; annual: number }[];
  /** Paying ÷ (paying + trialling) — what conversion rate should mean. */
  trialConversionRate: number;
  /** Paying ÷ all registered users, the figure this tab used to show. */
  signupConversionRate: number;
}

interface UserWithData extends Omit<User, "password"> {
  subscription?: Subscription;
  latestCheckIn?: CheckIn;
  totalCheckIns: number;
}

interface ActivityItem extends CheckIn {
  userName: string;
  userMobile: string;
}

interface OrgManager {
  id: string;
  firstName: string;
  lastName: string;
  mobile: string;
}

interface OrganisationWithStats {
  id: string;
  name: string;
  type: string;
  inviteCode: string;
  createdAt: string;
  stats: {
    totalMembers: number;
    activeMembers: number;
    checkInBreakdown: { green: number; amber: number; red: number };
  };
  managers: OrgManager[];
}

interface SMSLogItem {
  id: string;
  userId: string | null;
  type: string;
  toNumber: string;
  message: string;
  status: string;
  messageId: string | null;
  errorMessage: string | null;
  sentAt: string;
  userName: string | null;
}

interface CommunityWithDetails {
  id: string;
  name: string;
  description: string | null;
  visibilityMode: string;
  inviteCode: string;
  inviteLinkToken: string | null;
  isActive: boolean;
  organisationId: string | null;
  organisationName: string | null;
  memberCount: number;
  managers?: Array<{ id: string; firstName: string; lastName: string }>;
  createdAt: string;
}

function StatusBadge({ status }: { status: string }) {
  const colors: Record<string, string> = {
    GREEN: "bg-green-500/20 text-green-700 dark:text-green-400",
    AMBER: "bg-amber-500/20 text-amber-700 dark:text-amber-400",
    RED: "bg-red-500/20 text-red-700 dark:text-red-400",
  };
  return (
    <Badge className={`${colors[status] || ""} no-default-hover-elevate no-default-active-elevate`}>
      {status}
    </Badge>
  );
}

function SubscriptionBadge({ status }: { status: string }) {
  const colors: Record<string, string> = {
    TRIAL: "bg-blue-500/20 text-blue-700 dark:text-blue-400",
    TRIALING: "bg-blue-500/20 text-blue-700 dark:text-blue-400",
    ACTIVE: "bg-green-500/20 text-green-700 dark:text-green-400",
    GRACE: "bg-amber-500/20 text-amber-700 dark:text-amber-400",
    PAST_DUE: "bg-amber-500/20 text-amber-700 dark:text-amber-400",
    CANCELLED: "bg-muted text-muted-foreground",
    EXPIRED: "bg-red-500/20 text-red-700 dark:text-red-400",
  };
  return (
    <Badge className={`${colors[status] || ""} no-default-hover-elevate no-default-active-elevate`}>
      {status}
    </Badge>
  );
}

const SUBSCRIPTION_STATUSES = ["TRIALING", "ACTIVE", "PAST_DUE", "CANCELLED", "EXPIRED"];
const SUBSCRIPTION_PLANS = [
  { value: "INDIVIDUAL", label: "Individual (£24.99/yr)" },
  { value: "FAMILY", label: "Family (£49.99/yr, up to 5)" },
  // Legacy Stripe plans. Listed so pre-migration subscribers remain editable —
  // nobody new should be put on them.
  { value: "ANNUAL_20", label: "Annual (£20/yr) — legacy" },
  { value: "MONTHLY_2", label: "Monthly (£2/mo) — legacy" },
];
const EDITABLE_ROLES = [
  { value: "INDIVIDUAL", label: "Individual" },
  { value: "ORG_MEMBER", label: "Org Member" },
  { value: "ORG_ADMIN", label: "Org Admin" },
  // Platform admin used to be excluded, which meant a second admin could only
  // be made by editing the database directly — and so there was nowhere to
  // rotate the shared admin account to.
  { value: "ADMIN", label: "Platform Admin — full access" },
];

function toDateInput(value: string | Date | null | undefined): string {
  if (!value) return "";
  const d = new Date(value);
  if (isNaN(d.getTime())) return "";
  return format(d, "yyyy-MM-dd");
}

function EditUserDialog({
  user,
  onClose,
}: {
  user: UserWithData | null;
  onClose: () => void;
}) {
  const { toast } = useToast();
  const queryClient = useQueryClient();

  const hasSub = !!user?.subscription;

  const [firstName, setFirstName] = useState(user?.firstName ?? "");
  const [lastName, setLastName] = useState(user?.lastName ?? "");
  const [email, setEmail] = useState(user?.email ?? "");
  const [mobile, setMobile] = useState(user?.mobile ?? "");
  const [country, setCountry] = useState(user?.country ?? "");
  const [role, setRole] = useState(user?.role ?? "INDIVIDUAL");
  const [mobileVerified, setMobileVerified] = useState(!!user?.mobileVerified);

  const [createSub, setCreateSub] = useState(false);
  const [subStatus, setSubStatus] = useState(user?.subscription?.status ?? "TRIALING");
  const [subPlan, setSubPlan] = useState(user?.subscription?.plan ?? "INDIVIDUAL");
  const [trialEndAt, setTrialEndAt] = useState(toDateInput(user?.subscription?.trialEndAt));
  const [periodEndAt, setPeriodEndAt] = useState(toDateInput(user?.subscription?.currentPeriodEndAt));

  const showSubFields = hasSub || createSub;

  const saveMutation = useMutation({
    mutationFn: async () => {
      if (!user) return;
      // Only send fields the admin actually changed. Sending the whole record
      // would stamp the values loaded when the modal opened back over anything
      // that changed underneath (e.g. a Stripe webhook flipping the plan to
      // ACTIVE, or the user verifying their mobile).
      const payload: Record<string, unknown> = {};
      if (firstName !== (user.firstName ?? "")) payload.firstName = firstName;
      if (lastName !== (user.lastName ?? "")) payload.lastName = lastName;
      if (email !== (user.email ?? "")) payload.email = email;
      if (mobile !== (user.mobile ?? "")) payload.mobile = mobile;
      if (country !== (user.country ?? "")) payload.country = country;
      if (role !== (user.role ?? "INDIVIDUAL")) payload.role = role;
      if (mobileVerified !== !!user.mobileVerified) payload.mobileVerified = mobileVerified;

      if (showSubFields) {
        const subChanged =
          createSub ||
          subStatus !== (user.subscription?.status ?? "TRIALING") ||
          subPlan !== (user.subscription?.plan ?? "INDIVIDUAL") ||
          trialEndAt !== toDateInput(user.subscription?.trialEndAt) ||
          periodEndAt !== toDateInput(user.subscription?.currentPeriodEndAt);
        if (subChanged) {
          payload.subscription = {
            status: subStatus,
            plan: subPlan,
            trialEndAt: trialEndAt || null,
            currentPeriodEndAt: periodEndAt || null,
          };
        }
      }
      const res = await apiRequest("PATCH", `/api/admin/users/${user.id}`, payload);
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/admin/users"] });
      queryClient.invalidateQueries({ queryKey: ["/api/admin/stats"] });
      toast({ title: "User updated", description: "Changes have been saved." });
      onClose();
    },
    onError: (err: any) => {
      let description = "Please try again.";
      // apiRequest throws Error("<status>: <body>"), body is usually JSON { error }
      const msg = typeof err?.message === "string" ? err.message : "";
      const jsonStart = msg.indexOf("{");
      if (jsonStart !== -1) {
        try {
          const body = JSON.parse(msg.slice(jsonStart));
          if (body?.error) description = body.error;
        } catch {
          /* leave default */
        }
      }
      toast({ title: "Couldn't update user", description, variant: "destructive" });
    },
  });

  return (
    <Dialog open={!!user} onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Edit User</DialogTitle>
          <DialogDescription>
            Update this user's profile and subscription, then save.
          </DialogDescription>
        </DialogHeader>

        {user && (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <Label htmlFor="edit-firstName">First name</Label>
                <Input
                  id="edit-firstName"
                  value={firstName}
                  onChange={(e) => setFirstName(e.target.value)}
                  data-testid="input-edit-firstName"
                />
              </div>
              <div>
                <Label htmlFor="edit-lastName">Last name</Label>
                <Input
                  id="edit-lastName"
                  value={lastName}
                  onChange={(e) => setLastName(e.target.value)}
                  data-testid="input-edit-lastName"
                />
              </div>
            </div>

            <div>
              <Label htmlFor="edit-email">Email</Label>
              <Input
                id="edit-email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="(none)"
                data-testid="input-edit-email"
              />
            </div>

            <div>
              <Label htmlFor="edit-mobile">Mobile</Label>
              <Input
                id="edit-mobile"
                value={mobile}
                onChange={(e) => setMobile(e.target.value)}
                data-testid="input-edit-mobile"
              />
            </div>

            <div>
              <Label htmlFor="edit-country">Country</Label>
              <Input
                id="edit-country"
                value={country}
                onChange={(e) => setCountry(e.target.value)}
                data-testid="input-edit-country"
              />
            </div>

            <div>
              <Label htmlFor="edit-role">Role</Label>
              <Select value={role} onValueChange={setRole}>
                <SelectTrigger id="edit-role" data-testid="select-edit-role">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {EDITABLE_ROLES.map((r) => (
                    <SelectItem key={r.value} value={r.value}>{r.label}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {role === "ADMIN" && role !== user.role && (
                <div
                  className="mt-2 flex gap-2 rounded-lg border border-destructive/40 bg-destructive/5 p-3 text-xs"
                  data-testid="warning-promote-admin"
                >
                  <Shield className="mt-0.5 h-4 w-4 flex-shrink-0 text-destructive" />
                  <div className="space-y-1">
                    <p className="font-medium text-destructive">
                      This gives {firstName || "this user"} full platform access
                    </p>
                    <p className="text-muted-foreground">
                      They will be able to read every check-in, note and phone number, and to
                      delete user data. They need a verified mobile number. Once promoted they
                      move out of this list — manage them under Settings &rarr; Admin access.
                    </p>
                  </div>
                </div>
              )}
            </div>

            <div className="flex items-center justify-between rounded-lg border p-3">
              <div>
                <Label className="text-sm">Mobile verified</Label>
                <p className="text-xs text-muted-foreground">Whether the number has been confirmed.</p>
              </div>
              <Switch
                checked={mobileVerified}
                onCheckedChange={setMobileVerified}
                data-testid="switch-edit-mobile-verified"
              />
            </div>

            <div className="border-t pt-4">
              <div className="flex items-center justify-between mb-2">
                <h4 className="font-medium text-sm">Subscription</h4>
                {hasSub && <SubscriptionBadge status={subStatus} />}
              </div>

              {!hasSub && !createSub && (
                <div className="rounded-lg bg-muted/50 p-3 flex items-center justify-between gap-2">
                  <p className="text-sm text-muted-foreground">No subscription record.</p>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => setCreateSub(true)}
                    data-testid="button-create-subscription"
                  >
                    <Plus className="w-4 h-4 mr-1" />
                    Create
                  </Button>
                </div>
              )}

              {showSubFields && (
                <div className="space-y-3">
                  <div>
                    <Label htmlFor="edit-sub-status">Status</Label>
                    <Select value={subStatus} onValueChange={setSubStatus}>
                      <SelectTrigger id="edit-sub-status" data-testid="select-edit-sub-status">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {SUBSCRIPTION_STATUSES.map((s) => (
                          <SelectItem key={s} value={s}>{s}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div>
                    <Label htmlFor="edit-sub-plan">Plan</Label>
                    <Select value={subPlan} onValueChange={setSubPlan}>
                      <SelectTrigger id="edit-sub-plan" data-testid="select-edit-sub-plan">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {SUBSCRIPTION_PLANS.map((p) => (
                          <SelectItem key={p.value} value={p.value}>{p.label}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <Label htmlFor="edit-trial-end">Trial ends</Label>
                      <Input
                        id="edit-trial-end"
                        type="date"
                        value={trialEndAt}
                        onChange={(e) => setTrialEndAt(e.target.value)}
                        data-testid="input-edit-trial-end"
                      />
                    </div>
                    <div>
                      <Label htmlFor="edit-period-end">Period ends</Label>
                      <Input
                        id="edit-period-end"
                        type="date"
                        value={periodEndAt}
                        onChange={(e) => setPeriodEndAt(e.target.value)}
                        data-testid="input-edit-period-end"
                      />
                    </div>
                  </div>
                </div>
              )}
            </div>

            <div className="flex gap-2 pt-2">
              <Button
                className="flex-1"
                onClick={() => saveMutation.mutate()}
                disabled={saveMutation.isPending}
                data-testid="button-save-user"
              >
                {saveMutation.isPending && <Loader2 className="w-4 h-4 mr-2 animate-spin" />}
                Save Changes
              </Button>
              <Button
                variant="outline"
                onClick={onClose}
                disabled={saveMutation.isPending}
                data-testid="button-cancel-edit-user"
              >
                Cancel
              </Button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

/**
 * Downloads an authenticated file to disk.
 *
 * Exports are behind requireAdmin, so a plain <a href> would arrive without the
 * bearer token and 401. Fetching with the token and saving the resulting blob is
 * what makes an authenticated download work from a single-page app.
 */
async function downloadAuthenticatedFile(url: string, fallbackName: string): Promise<void> {
  const res = await apiRequest("GET", url);
  const blob = await res.blob();

  // Prefer the filename the server chose, so its timestamp is preserved.
  const disposition = res.headers.get("Content-Disposition") || "";
  const match = disposition.match(/filename="?([^"]+)"?/);
  const filename = match?.[1] || fallbackName;

  const objectUrl = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = objectUrl;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(objectUrl);
}

interface DryRunResult {
  dryRun: boolean;
  enabled: boolean;
  processed: number;
  wouldSend: number;
  skipped: Record<string, number>;
  recipients: { userId: string; name: string; mobile: string; detail?: string }[];
  channels: string[];
  note?: string;
}

const MANUAL_JOBS = [
  {
    key: "daily-reminders",
    label: "Daily Reminders",
    endpoint: "/api/admin/trigger-daily-reminders",
    description: "Nudges everyone who is due a reminder and hasn't checked in today.",
  },
  {
    key: "missed-alerts",
    label: "Missed Check-in Alerts",
    endpoint: "/api/admin/trigger-missed-checkin-alerts",
    description: "Tells people's connections that they have gone quiet past the threshold.",
  },
] as const;

/**
 * The two manual job buttons, with a preview step in front of them.
 *
 * Both of these send real SMS to real customers and cost real credit. There was
 * no dry run and no preview, so the only way to find out how many texts a click
 * would send was to click it. Now you preview first — who, how many, and why the
 * rest are being skipped — and the live send is a second, separate decision made
 * against those numbers.
 */
function ManualRunPanel() {
  const { toast } = useToast();
  const [preview, setPreview] = useState<{ job: string; result: DryRunResult } | null>(null);
  const [runningJob, setRunningJob] = useState<string | null>(null);
  const [previewingJob, setPreviewingJob] = useState<string | null>(null);

  const job = MANUAL_JOBS.find((j) => j.key === preview?.job);

  const runPreview = async (jobKey: string, endpoint: string) => {
    setPreviewingJob(jobKey);
    try {
      const res = await apiRequest("POST", endpoint, { dryRun: true });
      const result: DryRunResult = await res.json();
      setPreview({ job: jobKey, result });
    } catch (err: any) {
      toast({
        title: "Couldn't build preview",
        description: err?.message || "Please try again.",
        variant: "destructive",
      });
    } finally {
      setPreviewingJob(null);
    }
  };

  const runForReal = async (jobKey: string, endpoint: string, label: string) => {
    setRunningJob(jobKey);
    try {
      const res = await apiRequest("POST", endpoint, { dryRun: false });
      const data = await res.json();
      setPreview(null);
      toast({
        title: `${label} sent`,
        description: `Processed ${data.processed}, sent ${data.sent}.`,
      });
    } catch (err: any) {
      toast({
        title: `Couldn't run ${label.toLowerCase()}`,
        description: err?.message || "Please try again.",
        variant: "destructive",
      });
    } finally {
      setRunningJob(null);
    }
  };

  return (
    <div className="space-y-2 rounded-lg border p-3">
      <div className="flex items-start gap-2">
        <AlertTriangle className="mt-0.5 h-4 w-4 flex-shrink-0 text-amber-600" />
        <p className="text-xs text-muted-foreground">
          These send live SMS to real customers and cost credit. Preview first to see who
          would be contacted.
        </p>
      </div>

      <div className="flex flex-wrap gap-2">
        {MANUAL_JOBS.map((j) => (
          <Button
            key={j.key}
            size="sm"
            variant="outline"
            onClick={() => runPreview(j.key, j.endpoint)}
            disabled={previewingJob === j.key || runningJob !== null}
            data-testid={`button-preview-${j.key}`}
          >
            {previewingJob === j.key ? (
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
            ) : (
              <PlayCircle className="mr-2 h-4 w-4" />
            )}
            Preview {j.label}
          </Button>
        ))}
      </div>

      <Dialog
        open={!!preview}
        onOpenChange={(open) => { if (!open && !runningJob) setPreview(null); }}
      >
        <DialogContent className="max-h-[90vh] overflow-y-auto" data-testid="dialog-dry-run">
          <DialogHeader>
            <DialogTitle>{job?.label}: preview</DialogTitle>
            <DialogDescription>{job?.description}</DialogDescription>
          </DialogHeader>

          {preview && (
            <div className="space-y-4">
              {!preview.result.enabled ? (
                <div className="rounded-lg border border-amber-500/40 bg-amber-500/5 p-3 text-sm">
                  {preview.result.note}
                </div>
              ) : (
                <>
                  <div className="grid grid-cols-2 gap-3">
                    <div className="rounded-lg bg-muted/50 p-3 text-center">
                      <p className="text-2xl font-bold" data-testid="text-dry-run-would-send">
                        {preview.result.wouldSend}
                      </p>
                      <p className="text-xs text-muted-foreground">Would be messaged</p>
                    </div>
                    <div className="rounded-lg bg-muted/50 p-3 text-center">
                      <p className="text-2xl font-bold">{preview.result.processed}</p>
                      <p className="text-xs text-muted-foreground">Considered</p>
                    </div>
                  </div>

                  {preview.result.channels.length > 0 && (
                    <p className="text-xs text-muted-foreground">
                      Channels: {preview.result.channels.join(", ")}
                    </p>
                  )}

                  {Object.keys(preview.result.skipped).length > 0 && (
                    <div className="rounded-lg border p-3">
                      <h4 className="mb-2 text-sm font-medium">Skipped</h4>
                      {Object.entries(preview.result.skipped).map(([reason, count]) => (
                        <div key={reason} className="flex justify-between text-sm">
                          <span className="text-muted-foreground">{reason}</span>
                          <span className="font-medium">{count}</span>
                        </div>
                      ))}
                    </div>
                  )}

                  {preview.result.recipients.length > 0 && (
                    <div className="rounded-lg border p-3">
                      <h4 className="mb-2 text-sm font-medium">
                        Who would be contacted
                        {preview.result.wouldSend > preview.result.recipients.length &&
                          ` (first ${preview.result.recipients.length})`}
                      </h4>
                      <div className="max-h-48 space-y-1 overflow-y-auto">
                        {preview.result.recipients.map((r) => (
                          <div key={r.userId} className="flex justify-between gap-2 text-sm">
                            <span className="truncate">{r.name}</span>
                            <span className="flex-shrink-0 text-xs text-muted-foreground">
                              {r.detail || r.mobile}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {preview.result.note && (
                    <p className="text-xs text-muted-foreground">{preview.result.note}</p>
                  )}
                </>
              )}

              <div className="flex justify-end gap-2 border-t pt-3">
                <Button
                  variant="outline"
                  onClick={() => setPreview(null)}
                  disabled={!!runningJob}
                  data-testid="button-cancel-dry-run"
                >
                  Close
                </Button>
                <Button
                  variant="destructive"
                  onClick={() => job && runForReal(job.key, job.endpoint, job.label)}
                  disabled={
                    !!runningJob || !preview.result.enabled || preview.result.wouldSend === 0
                  }
                  data-testid="button-confirm-live-run"
                >
                  {runningJob && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                  {preview.result.wouldSend === 0
                    ? "Nothing to send"
                    : `Send for real (${preview.result.wouldSend})`}
                </Button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}

const ACTIVITY_PAGE_SIZE = 50;

/**
 * The platform-wide check-in feed.
 *
 * Was a fixed slice of the 100 most recent check-ins with no search, no filter
 * and no export — anything historical meant asking a developer to query the
 * database. It now searches by name, number or note text, filters by colour and
 * date range, pages through the full history and exports the current view.
 */
function ActivityTab() {
  const { toast } = useToast();

  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("ALL");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [offset, setOffset] = useState(0);
  const [isExporting, setIsExporting] = useState(false);

  const filterParams = () => {
    const params = new URLSearchParams();
    if (search.trim()) params.set("search", search.trim());
    if (status !== "ALL") params.set("status", status);
    if (from) params.set("from", from);
    if (to) params.set("to", to);
    return params;
  };

  const listParams = filterParams();
  listParams.set("limit", String(ACTIVITY_PAGE_SIZE));
  listParams.set("offset", String(offset));
  const listQuery = listParams.toString();

  const { data, isLoading, isFetching } = useQuery<{
    items: ActivityItem[];
    total: number;
    limit: number;
    offset: number;
  }>({
    queryKey: ["/api/admin/activity/search", listQuery],
    queryFn: async () => {
      const res = await apiRequest("GET", `/api/admin/activity/search?${listQuery}`);
      return res.json();
    },
  });

  const applySearch = () => {
    setOffset(0);
    setSearch(searchInput);
  };

  const resetFilters = () => {
    setSearchInput("");
    setSearch("");
    setStatus("ALL");
    setFrom("");
    setTo("");
    setOffset(0);
  };

  const handleExport = async () => {
    setIsExporting(true);
    try {
      await downloadAuthenticatedFile(
        `/api/admin/activity/export.csv?${filterParams().toString()}`,
        "check-in-activity.csv"
      );
      toast({
        title: "Export downloaded",
        description: "It contains private check-in notes — store it carefully.",
      });
    } catch (err: any) {
      toast({
        title: "Export failed",
        description: err?.message || "Please try again.",
        variant: "destructive",
      });
    } finally {
      setIsExporting(false);
    }
  };

  const total = data?.total ?? 0;
  const items = data?.items ?? [];
  const hasFilters = !!search || status !== "ALL" || !!from || !!to;
  const rangeStart = total === 0 ? 0 : offset + 1;
  const rangeEnd = Math.min(offset + ACTIVITY_PAGE_SIZE, total);

  return (
    <Card>
      <CardHeader className="gap-2 pb-2">
        <div className="flex flex-row items-center justify-between gap-2">
          <CardTitle className="text-base">Activity</CardTitle>
          <Button
            size="sm"
            variant="outline"
            onClick={handleExport}
            disabled={isExporting || total === 0}
            data-testid="button-export-activity"
          >
            {isExporting ? (
              <Loader2 className="mr-1 h-4 w-4 animate-spin" />
            ) : (
              <Download className="mr-1 h-4 w-4" />
            )}
            Export
          </Button>
        </div>
        <CardDescription>
          Every check-in across the platform. These are private wellbeing notes — open this
          tab only when you have a reason to.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="space-y-2 rounded-lg border p-3">
          <div className="flex gap-2">
            <Input
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter") applySearch(); }}
              placeholder="Name, mobile or note text"
              data-testid="input-activity-search"
            />
            <Button size="icon" onClick={applySearch} data-testid="button-activity-search">
              <Search className="h-4 w-4" />
            </Button>
          </div>

          <div className="grid grid-cols-3 gap-2">
            <div>
              <Label className="text-xs text-muted-foreground">Colour</Label>
              <Select
                value={status}
                onValueChange={(value) => { setStatus(value); setOffset(0); }}
              >
                <SelectTrigger data-testid="select-activity-status">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="ALL">All</SelectItem>
                  <SelectItem value="GREEN">Green</SelectItem>
                  <SelectItem value="AMBER">Amber</SelectItem>
                  <SelectItem value="RED">Red</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label className="text-xs text-muted-foreground">From</Label>
              <Input
                type="date"
                value={from}
                onChange={(e) => { setFrom(e.target.value); setOffset(0); }}
                data-testid="input-activity-from"
              />
            </div>
            <div>
              <Label className="text-xs text-muted-foreground">To</Label>
              <Input
                type="date"
                value={to}
                onChange={(e) => { setTo(e.target.value); setOffset(0); }}
                data-testid="input-activity-to"
              />
            </div>
          </div>

          <div className="flex items-center justify-between gap-2">
            <p className="text-xs text-muted-foreground" data-testid="text-activity-count">
              {isLoading
                ? "Loading..."
                : total === 0
                  ? "No matching check-ins"
                  : `Showing ${rangeStart}-${rangeEnd} of ${total}`}
            </p>
            {hasFilters && (
              <Button
                size="sm"
                variant="ghost"
                onClick={resetFilters}
                data-testid="button-activity-reset"
              >
                Clear filters
              </Button>
            )}
          </div>
        </div>

        {isLoading ? (
          <div className="flex items-center justify-center py-8">
            <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
          </div>
        ) : (
          <div className={`space-y-3 ${isFetching ? "opacity-60" : ""}`}>
            {items.map((item) => (
              <div
                key={item.id}
                className="flex items-center justify-between gap-4 rounded-lg bg-muted/50 p-3"
                data-testid={`activity-row-${item.id}`}
              >
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium">{item.userName}</p>
                  <p className="text-sm text-muted-foreground">
                    {format(new Date(item.createdAt), "MMM d, yyyy 'at' h:mm a")}
                  </p>
                  {item.note && (
                    <p className="mt-1 text-sm text-muted-foreground">{item.note}</p>
                  )}
                </div>
                <StatusBadge status={item.status} />
              </div>
            ))}
            {items.length === 0 && (
              <p className="py-4 text-center text-muted-foreground">
                {hasFilters ? "Nothing matches those filters" : "No activity yet"}
              </p>
            )}
          </div>
        )}

        {total > ACTIVITY_PAGE_SIZE && (
          <div className="flex items-center justify-between gap-2 border-t pt-3">
            <Button
              size="sm"
              variant="outline"
              onClick={() => setOffset(Math.max(0, offset - ACTIVITY_PAGE_SIZE))}
              disabled={offset === 0 || isFetching}
              data-testid="button-activity-prev"
            >
              Previous
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={() => setOffset(offset + ACTIVITY_PAGE_SIZE)}
              disabled={rangeEnd >= total || isFetching}
              data-testid="button-activity-next"
            >
              Next
            </Button>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

interface CommunityMemberRow {
  id: string;
  firstName: string;
  lastName: string;
  mobile: string;
  role: string;
  joinedAt: string;
}

/**
 * Members of one community, with the ability to remove them.
 *
 * The DELETE endpoint for this has always existed, but the Communities tab it
 * belongs to had no button opening it, so removing someone from a community
 * could not be done from the console at all.
 *
 * Loaded only when expanded — the community list endpoint returns counts, not
 * the members themselves.
 */
function CommunityMembersPanel({ communityId }: { communityId: string }) {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [confirmingMember, setConfirmingMember] = useState<CommunityMemberRow | null>(null);

  const { data, isLoading } = useQuery<{ members: CommunityMemberRow[] }>({
    queryKey: ["/api/admin/communities", communityId],
  });

  const removeMutation = useMutation({
    mutationFn: async (userId: string) => {
      const res = await apiRequest(
        "DELETE",
        `/api/admin/communities/${communityId}/members/${userId}`
      );
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/admin/communities", communityId] });
      queryClient.invalidateQueries({ queryKey: ["/api/admin/communities"] });
      setConfirmingMember(null);
      toast({
        title: "Member removed",
        description: "They no longer see or appear in this community.",
      });
    },
    onError: (err: any) => {
      toast({
        title: "Couldn't remove member",
        description: err?.message || "Please try again.",
        variant: "destructive",
      });
    },
  });

  if (isLoading) {
    return (
      <div className="flex items-center justify-center py-4">
        <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
      </div>
    );
  }

  const members = data?.members ?? [];

  if (members.length === 0) {
    return (
      <p className="py-3 text-center text-xs text-muted-foreground">
        Nobody has joined this community yet. Share its invite code to get people in.
      </p>
    );
  }

  return (
    <div className="space-y-2">
      {members.map((member) => (
        <div
          key={member.id}
          className="flex items-center justify-between gap-2 rounded-md bg-background p-2"
          data-testid={`community-member-${member.id}`}
        >
          <div className="min-w-0">
            <p className="truncate text-sm font-medium">
              {member.firstName} {member.lastName}
            </p>
            <p className="truncate text-xs text-muted-foreground">{member.mobile}</p>
          </div>
          <div className="flex flex-shrink-0 items-center gap-2">
            {member.role === "MANAGER" && (
              <Badge variant="secondary" className="text-xs">
                Manager
              </Badge>
            )}
            <Button
              size="icon"
              variant="ghost"
              onClick={() => setConfirmingMember(member)}
              disabled={removeMutation.isPending}
              data-testid={`button-remove-member-${member.id}`}
            >
              <X className="h-4 w-4 text-destructive" />
            </Button>
          </div>
        </div>
      ))}

      <Dialog
        open={!!confirmingMember}
        onOpenChange={(open) => { if (!open) setConfirmingMember(null); }}
      >
        <DialogContent data-testid="dialog-remove-member">
          <DialogHeader>
            <DialogTitle>Remove from community?</DialogTitle>
            <DialogDescription className="pt-2">
              {confirmingMember?.firstName} {confirmingMember?.lastName} will stop seeing this
              community's feed and will no longer appear in it. Their account and their own
              check-in history are not affected, and they can rejoin with the invite code.
            </DialogDescription>
          </DialogHeader>
          <div className="flex justify-end gap-2 pt-2">
            <Button
              variant="outline"
              onClick={() => setConfirmingMember(null)}
              disabled={removeMutation.isPending}
            >
              Cancel
            </Button>
            <Button
              variant="destructive"
              onClick={() => confirmingMember && removeMutation.mutate(confirmingMember.id)}
              disabled={removeMutation.isPending}
              data-testid="button-confirm-remove-member"
            >
              {removeMutation.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Remove
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}

/**
 * Confirmation for deleting a user.
 *
 * The trash icon used to delete the account on the first tap — no confirmation,
 * no undo — taking their check-in history, connections and subscription with it.
 * On a phone that is very easy to catch while scrolling the list, so the action
 * now requires reading who is about to be deleted and a second, deliberate tap.
 */
function DeleteUserDialog({
  user,
  onClose,
  onConfirm,
  isDeleting,
}: {
  user: UserWithData | null;
  onClose: () => void;
  onConfirm: (userId: string) => void;
  isDeleting: boolean;
}) {
  return (
    <Dialog open={!!user} onOpenChange={(open) => { if (!open && !isDeleting) onClose(); }}>
      <DialogContent data-testid="dialog-delete-user">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-destructive">
            <AlertTriangle className="h-5 w-5" />
            Delete this user?
          </DialogTitle>
          <DialogDescription asChild>
            <div className="space-y-3 pt-2">
              <p>
                This permanently deletes{" "}
                <span className="font-medium text-foreground">
                  {user?.firstName} {user?.lastName}
                </span>{" "}
                ({user?.mobile}) and everything attached to the account:
              </p>
              <ul className="list-inside list-disc space-y-1 text-sm">
                <li>
                  {user?.totalCheckIns ?? 0} check-in{user?.totalCheckIns === 1 ? "" : "s"},
                  including their notes
                </li>
                <li>All personal connections</li>
                <li>Their subscription record</li>
              </ul>
              <p className="font-medium text-destructive">This cannot be undone.</p>
              <p className="text-xs">
                Wanted to keep the data? Close this and use Settings &rarr; Export before
                deleting.
              </p>
            </div>
          </DialogDescription>
        </DialogHeader>
        <div className="flex justify-end gap-2 pt-2">
          <Button
            variant="outline"
            onClick={onClose}
            disabled={isDeleting}
            data-testid="button-cancel-delete-user"
          >
            Cancel
          </Button>
          <Button
            variant="destructive"
            onClick={() => user && onConfirm(user.id)}
            disabled={isDeleting}
            data-testid="button-confirm-delete-user"
          >
            {isDeleting && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            Delete user
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

export default function AdminPage() {
  const { user, logout } = useAuth();
  const [, setLocation] = useLocation();
  const { toast } = useToast();
  const queryClient = useQueryClient();

  const { data: stats, isLoading: loadingStats } = useQuery<AdminStats>({
    queryKey: ["/api/admin/stats"],
    enabled: !!user && user.role === "ADMIN",
  });

  const { data: users, isLoading: loadingUsers } = useQuery<UserWithData[]>({
    queryKey: ["/api/admin/users"],
    enabled: !!user && user.role === "ADMIN",
  });

  const { data: organisations, isLoading: loadingOrgs } = useQuery<OrganisationWithStats[]>({
    queryKey: ["/api/admin/organisations"],
    enabled: !!user && user.role === "ADMIN",
  });

  const { data: smsLogs, isLoading: loadingSmsLogs } = useQuery<SMSLogItem[]>({
    queryKey: ["/api/admin/sms-logs"],
    enabled: !!user && user.role === "ADMIN",
  });

  const { data: notificationRules, isLoading: loadingRules } = useQuery<NotificationRule[]>({
    queryKey: ["/api/admin/notification-rules"],
    enabled: !!user && user.role === "ADMIN",
  });

  const { data: messageTemplates, isLoading: loadingTemplates } = useQuery<MessageTemplate[]>({
    queryKey: ["/api/admin/message-templates"],
    enabled: !!user && user.role === "ADMIN",
  });

  const { data: communities, isLoading: loadingCommunities } = useQuery<CommunityWithDetails[]>({
    queryKey: ["/api/admin/communities"],
    enabled: !!user && user.role === "ADMIN",
  });

  // Lets the Alerts tab name the offset actually in force instead of claiming
  // everything is GMT.
  const { data: serverTime } = useQuery<{
    ukTime: string;
    abbreviation: string;
    isSummerTime: boolean;
  }>({
    queryKey: ["/api/admin/server-time"],
    enabled: !!user && user.role === "ADMIN",
  });

  const [editingUser, setEditingUser] = useState<UserWithData | null>(null);
  const [deletingUser, setDeletingUser] = useState<UserWithData | null>(null);
  const [showCreateOrg, setShowCreateOrg] = useState(false);
  const [showCreateCommunity, setShowCreateCommunity] = useState(false);
  const [showManagerInvite, setShowManagerInvite] = useState<string | null>(null);
  const [expandedCommunityId, setExpandedCommunityId] = useState<string | null>(null);
  const [newCommunityName, setNewCommunityName] = useState("");
  const [newCommunityDescription, setNewCommunityDescription] = useState("");
  const [newCommunityOrgId, setNewCommunityOrgId] = useState("");
  const [newCommunityVisibility, setNewCommunityVisibility] = useState("ALL_SEE_ALL");
  const [newManagerMobile, setNewManagerMobile] = useState("");
  const [newOrgName, setNewOrgName] = useState("");
  const [newOrgType, setNewOrgType] = useState("COMPANY");
  const [selectedManagerUserId, setSelectedManagerUserId] = useState("");

  const createOrgMutation = useMutation({
    mutationFn: async ({ name, type }: { name: string; type: string }) => {
      const res = await apiRequest("POST", "/api/admin/organisations", { name, type });
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/admin/organisations"] });
      setShowCreateOrg(false);
      setNewOrgName("");
      setNewOrgType("COMPANY");
      toast({
        title: "Organisation created",
        description: "The organisation has been created with a unique invite code.",
      });
    },
    onError: () => {
      toast({
        title: "Couldn't create organisation",
        description: "Please try again.",
        variant: "destructive",
      });
    },
  });

  const addManagerMutation = useMutation({
    mutationFn: async ({ orgId, userId }: { orgId: string; userId: string }) => {
      const res = await apiRequest("POST", `/api/admin/organisations/${orgId}/managers`, { userId });
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/admin/organisations"] });
      queryClient.invalidateQueries({ queryKey: ["/api/admin/users"] });
      setSelectedManagerUserId("");
      toast({
        title: "Manager added",
        description: "They can now manage this organisation and see its members' check-ins.",
      });
    },
    onError: () => {
      toast({
        title: "Couldn't add manager",
        description: "Please try again.",
        variant: "destructive",
      });
    },
  });

  const createCommunityMutation = useMutation({
    mutationFn: async ({ name, description, organisationId, visibilityMode, managerMobile }: { 
      name: string; 
      description: string; 
      organisationId: string; 
      visibilityMode: string;
      managerMobile?: string;
    }) => {
      const res = await apiRequest("POST", "/api/admin/communities", { 
        name, 
        description, 
        organisationId, 
        visibilityMode,
        managerMobile
      });
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/admin/communities"] });
      setShowCreateCommunity(false);
      setNewCommunityName("");
      setNewCommunityDescription("");
      setNewCommunityOrgId("");
      setNewCommunityVisibility("ALL_SEE_ALL");
      setNewManagerMobile("");
      toast({
        title: "Community created",
        description: "The community has been created successfully.",
      });
    },
    onError: () => {
      toast({
        title: "Couldn't create community",
        description: "Please try again.",
        variant: "destructive",
      });
    },
  });

  const sendManagerInviteMutation = useMutation({
    mutationFn: async ({ communityId, mobile }: { communityId: string; mobile: string }) => {
      const res = await apiRequest("POST", `/api/admin/communities/${communityId}/manager-invites`, { mobile });
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/admin/communities"] });
      setShowManagerInvite(null);
      setNewManagerMobile("");
      toast({
        title: "Manager invite sent",
        description: "SMS invitation sent to the mobile number.",
      });
    },
    onError: () => {
      toast({
        title: "Couldn't send invite",
        description: "Please try again.",
        variant: "destructive",
      });
    },
  });

  const toggleCommunityActiveMutation = useMutation({
    mutationFn: async ({ id, isActive }: { id: string; isActive: boolean }) => {
      const res = await apiRequest("PATCH", `/api/admin/communities/${id}`, { isActive });
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/admin/communities"] });
      toast({
        title: "Community updated",
      });
    },
    onError: () => {
      toast({
        title: "Couldn't update community",
        variant: "destructive",
      });
    },
  });

  const rotateCommunityInviteMutation = useMutation({
    mutationFn: async (id: string) => {
      const res = await apiRequest("POST", `/api/admin/communities/${id}/rotate-invite`);
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/admin/communities"] });
      toast({
        title: "Invite code rotated",
        description: "A new invite code has been generated.",
      });
    },
    onError: () => {
      toast({
        title: "Couldn't rotate invite",
        variant: "destructive",
      });
    },
  });

  const updateRuleMutation = useMutation({
    mutationFn: async ({ alertType, updates }: { alertType: string; updates: Partial<NotificationRule> }) => {
      const res = await apiRequest("PATCH", `/api/admin/notification-rules/${alertType}`, updates);
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/admin/notification-rules"] });
      toast({
        title: "Rule updated",
        description: "Notification rule has been updated.",
      });
    },
    onError: () => {
      toast({
        title: "Couldn't update rule",
        description: "Please try again.",
        variant: "destructive",
      });
    },
  });

  // Message template editing state
  const [editingTemplate, setEditingTemplate] = useState<string | null>(null);
  const [editedTemplateText, setEditedTemplateText] = useState("");

  const updateTemplateMutation = useMutation({
    mutationFn: async ({ type, template }: { type: string; template: string }) => {
      const res = await apiRequest("PATCH", `/api/admin/message-templates/${type}`, { template });
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/admin/message-templates"] });
      setEditingTemplate(null);
      toast({
        title: "Template updated",
        description: "The message template has been saved.",
      });
    },
    onError: () => {
      toast({
        title: "Failed to update template",
        variant: "destructive",
      });
    },
  });

  const resetTemplateMutation = useMutation({
    mutationFn: async (type: string) => {
      const res = await apiRequest("POST", `/api/admin/message-templates/${type}/reset`);
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/admin/message-templates"] });
      setEditingTemplate(null);
      toast({
        title: "Template reset",
        description: "The message template has been reset to default.",
      });
    },
    onError: () => {
      toast({
        title: "Failed to reset template",
        variant: "destructive",
      });
    },
  });

  const copyInviteCode = (code: string) => {
    navigator.clipboard.writeText(code);
    toast({
      title: "Copied",
      description: "Invite code copied to clipboard.",
    });
  };

  const deleteUserMutation = useMutation({
    mutationFn: async (userId: string) => {
      const res = await apiRequest("DELETE", `/api/admin/users/${userId}`);
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/admin/users"] });
      queryClient.invalidateQueries({ queryKey: ["/api/admin/stats"] });
      setDeletingUser(null);
      toast({
        title: "User deleted",
        description: "The user and their data have been removed.",
      });
    },
    onError: () => {
      toast({
        title: "Couldn't delete user",
        description: "Please try again.",
        variant: "destructive",
      });
    },
  });

  const handleLogout = () => {
    logout();
    setLocation("/login");
  };

  if (!user || user.role !== "ADMIN") {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background">
        <Card className="w-full max-w-md mx-4">
          <CardContent className="pt-6 text-center">
            <p className="text-muted-foreground">You don't have access to this page.</p>
            <Button className="mt-4" onClick={() => setLocation("/login")}>
              Go to Login
            </Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-background pb-6">
      <header className="sticky top-0 z-50 bg-background border-b">
        <div className="max-w-md mx-auto px-4 py-3 flex items-center justify-between gap-2">
          <div>
            <h1 className="text-lg font-headline font-bold text-foreground">Check-In Admin</h1>
            <p className="text-xs text-muted-foreground">Dashboard</p>
          </div>
          <Button variant="ghost" size="icon" onClick={handleLogout} data-testid="button-admin-logout">
            <LogOut className="w-5 h-5" />
          </Button>
        </div>
      </header>

      <main className="max-w-md mx-auto px-4 py-4">
        <div className="grid grid-cols-2 gap-3 mb-4">
          <Card>
            <CardContent className="pt-4">
              <div className="flex items-center gap-3">
                <div className="p-2 rounded-lg bg-primary/10">
                  <Users className="w-5 h-5 text-primary" />
                </div>
                <div>
                  <p className="text-2xl font-bold">{loadingStats ? "-" : stats?.totalUsers}</p>
                  <p className="text-xs text-muted-foreground">Total Users</p>
                </div>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardContent className="pt-4">
              <div className="flex items-center gap-3">
                <div className="p-2 rounded-lg bg-green-500/10">
                  <TrendingUp className="w-5 h-5 text-green-600" />
                </div>
                <div>
                  <p className="text-2xl font-bold">{loadingStats ? "-" : stats?.activeUsers}</p>
                  <p className="text-xs text-muted-foreground">Active (7d)</p>
                </div>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardContent className="pt-4">
              <div className="flex items-center gap-3">
                <div className="p-2 rounded-lg bg-blue-500/10">
                  <Activity className="w-5 h-5 text-blue-600" />
                </div>
                <div>
                  <p className="text-2xl font-bold">{loadingStats ? "-" : stats?.totalCheckIns}</p>
                  <p className="text-xs text-muted-foreground">Check-ins</p>
                </div>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardContent className="pt-4">
              <div className="flex items-center gap-3">
                <div className="p-2 rounded-lg bg-amber-500/10">
                  <DollarSign className="w-5 h-5 text-amber-600" />
                </div>
                <div>
                  <p className="text-2xl font-bold">
                    {loadingStats ? "-" : `£${(stats?.estimatedMonthlyRevenue ?? 0).toFixed(2)}`}
                  </p>
                  <p className="text-xs text-muted-foreground">Est. Revenue/mo</p>
                </div>
              </div>
            </CardContent>
          </Card>
        </div>

        <Card className="mb-4">
          <CardHeader className="pb-2">
            <CardTitle className="flex items-center gap-2 text-base">
              <BarChart3 className="w-4 h-4" />
              Check-in Breakdown (30d)
            </CardTitle>
          </CardHeader>
          <CardContent>
            {loadingStats ? (
              <div className="h-16 flex items-center justify-center">
                <Loader2 className="w-6 h-6 animate-spin text-muted-foreground" />
              </div>
            ) : (
              <div className="grid grid-cols-3 gap-2">
                <div className="text-center p-3 bg-green-500/10 rounded-lg">
                  <p className="text-2xl font-bold text-green-600">{stats?.checkInBreakdown.green}</p>
                  <p className="text-xs text-muted-foreground">Green</p>
                </div>
                <div className="text-center p-3 bg-amber-500/10 rounded-lg">
                  <p className="text-2xl font-bold text-amber-600">{stats?.checkInBreakdown.amber}</p>
                  <p className="text-xs text-muted-foreground">Amber</p>
                </div>
                <div className="text-center p-3 bg-red-500/10 rounded-lg">
                  <p className="text-2xl font-bold text-red-600">{stats?.checkInBreakdown.red}</p>
                  <p className="text-xs text-muted-foreground">Red</p>
                </div>
              </div>
            )}
          </CardContent>
        </Card>

        <Tabs defaultValue="users" className="w-full">
          <TabsList className="w-full mb-4 h-auto flex-wrap gap-1 p-1">
            <TabsTrigger value="users" className="flex-1 text-xs px-2" data-testid="tab-users">
              Users
            </TabsTrigger>
            <TabsTrigger value="activity" className="flex-1 text-xs px-2" data-testid="tab-activity">
              Activity
            </TabsTrigger>
            {/*
              Was "Groups", while the card inside said "Communities" and the
              thing it created was an Organisation — three names for one entity.
              Organisations and Communities are now named consistently wherever
              they appear, and Communities has the tab it was always missing.
            */}
            <TabsTrigger value="organisations" className="flex-1 text-xs px-2" data-testid="tab-organisations">
              Orgs
            </TabsTrigger>
            <TabsTrigger value="communities" className="flex-1 text-xs px-2" data-testid="tab-communities">
              Communities
            </TabsTrigger>
            <TabsTrigger value="sms" className="flex-1 text-xs px-2" data-testid="tab-sms">
              SMS
            </TabsTrigger>
            <TabsTrigger value="alerts" className="flex-1 text-xs px-2" data-testid="tab-alerts">
              Alerts
            </TabsTrigger>
            <TabsTrigger value="revenue" className="flex-1 text-xs px-2" data-testid="tab-revenue">
              Revenue
            </TabsTrigger>
            <TabsTrigger value="discounts" className="flex-1 text-xs px-2" data-testid="tab-discounts">
              Discounts
            </TabsTrigger>
            <TabsTrigger value="settings" className="flex-1 text-xs px-2" data-testid="tab-settings">
              Settings
            </TabsTrigger>
          </TabsList>

          <TabsContent value="users">
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-base">All Users</CardTitle>
              </CardHeader>
              <CardContent>
                {loadingUsers ? (
                  <div className="flex items-center justify-center py-8">
                    <Loader2 className="w-6 h-6 animate-spin text-muted-foreground" />
                  </div>
                ) : (
                  <div className="space-y-3">
                    {users?.map((u) => (
                      <div
                        key={u.id}
                        className="flex items-center justify-between gap-4 p-3 rounded-lg bg-muted/50 cursor-pointer hover-elevate"
                        onClick={() => setEditingUser(u)}
                        role="button"
                        tabIndex={0}
                        onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); setEditingUser(u); } }}
                        data-testid={`user-row-${u.id}`}
                      >
                        <div className="flex items-center gap-3 flex-1 min-w-0">
                          <Avatar className="w-10 h-10">
                            <AvatarFallback>
                              {u.firstName[0]}{u.lastName[0]}
                            </AvatarFallback>
                          </Avatar>
                          <div className="min-w-0">
                            <p className="font-medium truncate">{u.firstName} {u.lastName}</p>
                            <p className="text-sm text-muted-foreground truncate">{u.mobile}</p>
                          </div>
                        </div>
                        <div className="flex items-center gap-2 flex-shrink-0">
                          {u.subscription && (
                            <SubscriptionBadge status={u.subscription.status} />
                          )}
                          {u.latestCheckIn && (
                            <StatusBadge status={u.latestCheckIn.status} />
                          )}
                          <Button
                            size="icon"
                            variant="ghost"
                            onClick={(e) => { e.stopPropagation(); setEditingUser(u); }}
                            data-testid={`button-edit-user-${u.id}`}
                          >
                            <Pencil className="w-4 h-4" />
                          </Button>
                          <Button
                            size="icon"
                            variant="ghost"
                            onClick={(e) => { e.stopPropagation(); setDeletingUser(u); }}
                            disabled={deleteUserMutation.isPending}
                            data-testid={`button-delete-user-${u.id}`}
                          >
                            <Trash2 className="w-4 h-4 text-destructive" />
                          </Button>
                        </div>
                      </div>
                    ))}
                    {users?.length === 0 && (
                      <p className="text-center text-muted-foreground py-4">No users yet</p>
                    )}
                  </div>
                )}
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="activity">
            <ActivityTab />
          </TabsContent>

          <TabsContent value="organisations">
            <Card>
              <CardHeader className="gap-2 pb-2">
                <div className="flex flex-row items-center justify-between gap-2">
                  <CardTitle className="flex items-center gap-2 text-base">
                    <Building2 className="w-4 h-4" />
                    Organisations
                  </CardTitle>
                  <Button size="sm" onClick={() => setShowCreateOrg(true)} data-testid="button-create-org">
                    <Plus className="w-4 h-4 mr-1" />
                    Create
                  </Button>
                </div>
                <CardDescription>
                  A customer that has bought Check-In for its people — a company, charity or
                  club. Communities live inside an organisation.
                </CardDescription>
              </CardHeader>
              <CardContent>
                {loadingOrgs ? (
                  <div className="flex items-center justify-center py-8">
                    <Loader2 className="w-6 h-6 animate-spin text-muted-foreground" />
                  </div>
                ) : (
                  <div className="space-y-4">
                    {organisations?.map((org) => {
                      // Anyone who could plausibly manage this organisation:
                      // every non-admin account that isn't already one of its
                      // managers. Admins are excluded because the server would
                      // have to overwrite their role to add them.
                      const existingManagerIds = new Set((org.managers ?? []).map((m) => m.id));
                      const managerCandidates = (users ?? []).filter(
                        (u) => u.role !== "ADMIN" && !existingManagerIds.has(u.id)
                      );

                      return (
                      <div 
                        key={org.id} 
                        className="p-4 rounded-lg bg-muted/50 space-y-3"
                        data-testid={`org-row-${org.id}`}
                      >
                        <div className="flex items-center justify-between gap-4 flex-wrap">
                          <div>
                            <p className="font-medium">{org.name}</p>
                            <Badge variant="outline" className="mt-1">
                              {org.type}
                            </Badge>
                          </div>
                          <div className="flex items-center gap-2">
                            <code className="px-2 py-1 bg-background rounded text-sm font-mono">
                              {org.inviteCode}
                            </code>
                            <Button 
                              size="icon" 
                              variant="ghost" 
                              onClick={() => copyInviteCode(org.inviteCode)}
                              data-testid={`button-copy-code-${org.id}`}
                            >
                              <Copy className="w-4 h-4" />
                            </Button>
                          </div>
                        </div>

                        <div className="grid grid-cols-3 gap-2 text-center text-sm">
                          <div className="p-2 bg-background rounded">
                            <p className="font-bold">{org.stats.totalMembers}</p>
                            <p className="text-muted-foreground text-xs">Members</p>
                          </div>
                          <div className="p-2 bg-background rounded">
                            <p className="font-bold">{org.stats.activeMembers}</p>
                            <p className="text-muted-foreground text-xs">Active (7d)</p>
                          </div>
                          <div className="p-2 bg-background rounded flex flex-col items-center">
                            <div className="flex gap-1 text-xs">
                              <span className="text-green-600">{org.stats.checkInBreakdown.green}</span>
                              <span className="text-muted-foreground">/</span>
                              <span className="text-amber-600">{org.stats.checkInBreakdown.amber}</span>
                              <span className="text-muted-foreground">/</span>
                              <span className="text-red-600">{org.stats.checkInBreakdown.red}</span>
                            </div>
                            <p className="text-muted-foreground text-xs">G/A/R</p>
                          </div>
                        </div>

                        <div className="pt-2 border-t space-y-3">
                          {org.managers && org.managers.length > 0 && (
                            <div>
                              <p className="text-sm text-muted-foreground mb-2">Managers:</p>
                              <div className="flex flex-wrap gap-2">
                                {org.managers.map((manager) => (
                                  <Badge 
                                    key={manager.id} 
                                    variant="secondary"
                                    className="flex items-center gap-1"
                                    data-testid={`manager-badge-${manager.id}`}
                                  >
                                    <UserCheck className="w-3 h-3" />
                                    {manager.firstName} {manager.lastName}
                                  </Badge>
                                ))}
                              </div>
                            </div>
                          )}
                          <div>
                            <p className="text-sm text-muted-foreground mb-2">Add manager:</p>
                            <div className="flex gap-2">
                              <Select 
                                value={selectedManagerUserId}
                                onValueChange={setSelectedManagerUserId}
                              >
                                <SelectTrigger className="flex-1" data-testid={`select-manager-${org.id}`}>
                                  <SelectValue placeholder={
                                    managerCandidates.length === 0
                                      ? "No eligible users"
                                      : "Select user..."
                                  } />
                                </SelectTrigger>
                                <SelectContent>
                                  {managerCandidates.map((u) => (
                                    <SelectItem key={u.id} value={u.id}>
                                      {u.firstName} {u.lastName}
                                      {u.organisationId && u.organisationId !== org.id
                                        ? " — in another org"
                                        : ""}
                                    </SelectItem>
                                  ))}
                                </SelectContent>
                              </Select>
                              <Button 
                                size="icon"
                                disabled={!selectedManagerUserId || addManagerMutation.isPending}
                                onClick={() => addManagerMutation.mutate({ orgId: org.id, userId: selectedManagerUserId })}
                                data-testid={`button-add-manager-${org.id}`}
                              >
                                {addManagerMutation.isPending ? (
                                  <Loader2 className="w-4 h-4 animate-spin" />
                                ) : (
                                  <UserPlus className="w-4 h-4" />
                                )}
                              </Button>
                            </div>
                            {/*
                              This list used to be restricted to users with no
                              organisation whose role was exactly INDIVIDUAL, and
                              said nothing when someone was missing — you simply
                              could not find them. It now offers anyone who could
                              legitimately manage this organisation, marks those
                              already attached elsewhere, and explains itself when
                              there is genuinely nobody to show.
                            */}
                            {managerCandidates.length === 0 ? (
                              <p className="mt-2 text-xs text-muted-foreground">
                                Nobody is eligible yet. Managers are drawn from registered
                                users who aren't already managing this organisation and
                                aren't platform admins. Once someone has registered, they
                                will appear here.
                              </p>
                            ) : (
                              <p className="mt-2 text-xs text-muted-foreground">
                                Adding someone makes them an org manager and moves them into
                                this organisation.
                              </p>
                            )}
                          </div>
                        </div>
                      </div>
                      );
                    })}
                    {organisations?.length === 0 && (
                      <p className="text-center text-muted-foreground py-4">No organisations yet</p>
                    )}
                  </div>
                )}
              </CardContent>
            </Card>

            <Dialog open={showCreateOrg} onOpenChange={setShowCreateOrg}>
              <DialogContent>
                <DialogHeader>
                  <DialogTitle>Create Organisation</DialogTitle>
                  <DialogDescription>
                    The customer itself. You can add communities inside it afterwards.
                  </DialogDescription>
                </DialogHeader>
                <div className="space-y-4">
                  <div>
                    <Label htmlFor="org-name">Organisation Name</Label>
                    <Input
                      id="org-name"
                      value={newOrgName}
                      onChange={(e) => setNewOrgName(e.target.value)}
                      placeholder="e.g. Acme Corporation"
                      data-testid="input-org-name"
                    />
                  </div>
                  <div>
                    <Label htmlFor="org-type">Type</Label>
                    <Select value={newOrgType} onValueChange={setNewOrgType}>
                      <SelectTrigger data-testid="select-org-type">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="COMPANY">Company</SelectItem>
                        <SelectItem value="CHARITY">Charity</SelectItem>
                        <SelectItem value="CLUB">Club</SelectItem>
                        <SelectItem value="OTHER">Other</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <Button 
                    className="w-full"
                    onClick={() => createOrgMutation.mutate({ name: newOrgName, type: newOrgType })}
                    disabled={!newOrgName.trim() || createOrgMutation.isPending}
                    data-testid="button-confirm-create-org"
                  >
                    {createOrgMutation.isPending ? (
                      <Loader2 className="w-4 h-4 animate-spin mr-2" />
                    ) : null}
                    Create Organisation
                  </Button>
                </div>
              </DialogContent>
            </Dialog>
          </TabsContent>

          <TabsContent value="communities">
            <Card>
              <CardHeader className="gap-2 pb-2">
                <div className="flex flex-row items-center justify-between gap-2">
                  <CardTitle className="flex items-center gap-2 text-base">
                    <Users className="w-4 h-4" />
                    Communities
                  </CardTitle>
                  <Button size="sm" onClick={() => setShowCreateCommunity(true)} data-testid="button-create-community">
                    <Plus className="w-4 h-4 mr-1" />
                    Create
                  </Button>
                </div>
                <CardDescription>
                  A group of people inside an organisation. Set who can see whose check-ins,
                  rotate the invite code if it leaks, invite managers by SMS and manage members.
                </CardDescription>
              </CardHeader>
              <CardContent>
                {loadingCommunities ? (
                  <div className="flex items-center justify-center py-8">
                    <Loader2 className="w-6 h-6 animate-spin text-muted-foreground" />
                  </div>
                ) : (
                  <div className="space-y-4">
                    {communities?.map((community) => (
                      <div 
                        key={community.id} 
                        className="p-4 rounded-lg bg-muted/50 space-y-3"
                        data-testid={`community-row-${community.id}`}
                      >
                        <div className="flex items-center justify-between gap-4 flex-wrap">
                          <div>
                            <div className="flex items-center gap-2">
                              <p className="font-medium">{community.name}</p>
                              {!community.isActive && (
                                <Badge variant="destructive" className="text-xs">Disabled</Badge>
                              )}
                            </div>
                            <p className="text-sm text-muted-foreground">{community.organisationName}</p>
                            <div className="flex items-center gap-2 mt-1">
                              <Badge variant="outline" className="text-xs">
                                {community.visibilityMode === "ALL_SEE_ALL" ? "Open" : "Manager-Only"}
                              </Badge>
                              <span className="text-xs text-muted-foreground">
                                {community.memberCount} members
                              </span>
                            </div>
                            {community.managers && community.managers.length > 0 && (
                              <div className="flex items-center gap-1 mt-1 text-xs text-muted-foreground">
                                <span className="font-medium">Managers:</span>
                                <span>
                                  {community.managers.map((m: { id: string; firstName: string; lastName: string }) => 
                                    `${m.firstName} ${m.lastName}`
                                  ).join(", ")}
                                </span>
                              </div>
                            )}
                            {(!community.managers || community.managers.length === 0) && (
                              <div className="flex items-center gap-1 mt-1 text-xs text-amber-600 dark:text-amber-400">
                                <span>No managers assigned</span>
                              </div>
                            )}
                          </div>
                          <div className="flex items-center gap-2">
                            <code className="px-2 py-1 bg-background rounded text-sm font-mono">
                              {community.inviteCode}
                            </code>
                            <Button 
                              size="icon" 
                              variant="ghost" 
                              onClick={() => copyInviteCode(community.inviteCode)}
                              data-testid={`button-copy-code-${community.id}`}
                            >
                              <Copy className="w-4 h-4" />
                            </Button>
                          </div>
                        </div>

                        <div className="flex items-center justify-between pt-2 border-t gap-2 flex-wrap">
                          <div className="flex items-center gap-2">
                            <Switch
                              checked={community.isActive}
                              onCheckedChange={(checked) => 
                                toggleCommunityActiveMutation.mutate({ id: community.id, isActive: checked })
                              }
                              data-testid={`switch-active-${community.id}`}
                            />
                            <span className="text-sm text-muted-foreground">Active</span>
                          </div>
                          <div className="flex gap-2">
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => rotateCommunityInviteMutation.mutate(community.id)}
                              disabled={rotateCommunityInviteMutation.isPending}
                              data-testid={`button-rotate-${community.id}`}
                            >
                              Rotate Code
                            </Button>
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => setShowManagerInvite(community.id)}
                              data-testid={`button-invite-manager-${community.id}`}
                            >
                              <UserPlus className="w-4 h-4 mr-1" />
                              Invite Manager
                            </Button>
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() =>
                                setExpandedCommunityId(
                                  expandedCommunityId === community.id ? null : community.id
                                )
                              }
                              data-testid={`button-members-${community.id}`}
                            >
                              <Users className="w-4 h-4 mr-1" />
                              {expandedCommunityId === community.id ? "Hide" : "Members"}
                            </Button>
                          </div>
                        </div>

                        {expandedCommunityId === community.id && (
                          <div className="border-t pt-3">
                            <p className="mb-2 text-sm text-muted-foreground">
                              Members ({community.memberCount})
                            </p>
                            <CommunityMembersPanel communityId={community.id} />
                          </div>
                        )}
                      </div>
                    ))}
                    {communities?.length === 0 && (
                      <p className="text-center text-muted-foreground py-4">No communities yet</p>
                    )}
                  </div>
                )}
              </CardContent>
            </Card>

            <Dialog open={showCreateCommunity} onOpenChange={setShowCreateCommunity}>
              <DialogContent>
                <DialogHeader>
                  <DialogTitle>Create Community</DialogTitle>
                </DialogHeader>
                <div className="space-y-4">
                  <div>
                    <Label htmlFor="community-org">Parent Organisation</Label>
                    <Select value={newCommunityOrgId} onValueChange={setNewCommunityOrgId}>
                      <SelectTrigger data-testid="select-community-org">
                        <SelectValue placeholder="Select organisation..." />
                      </SelectTrigger>
                      <SelectContent>
                        {organisations?.map((org) => (
                          <SelectItem key={org.id} value={org.id}>
                            {org.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div>
                    <Label htmlFor="community-name">Community Name</Label>
                    <Input
                      id="community-name"
                      value={newCommunityName}
                      onChange={(e) => setNewCommunityName(e.target.value)}
                      placeholder="e.g. Engineering Team"
                      data-testid="input-community-name"
                    />
                  </div>
                  <div>
                    <Label htmlFor="community-description">Description (optional)</Label>
                    <Input
                      id="community-description"
                      value={newCommunityDescription}
                      onChange={(e) => setNewCommunityDescription(e.target.value)}
                      placeholder="Brief description..."
                      data-testid="input-community-description"
                    />
                  </div>
                  <div>
                    <Label htmlFor="community-visibility">Visibility Mode</Label>
                    <Select value={newCommunityVisibility} onValueChange={setNewCommunityVisibility}>
                      <SelectTrigger data-testid="select-community-visibility">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="ALL_SEE_ALL">Open - All members see each other</SelectItem>
                        <SelectItem value="ADMIN_ONLY">Manager-Only - Only managers see check-ins</SelectItem>
                      </SelectContent>
                    </Select>
                    <p className="text-xs text-muted-foreground mt-1">
                      {newCommunityVisibility === "ALL_SEE_ALL" 
                        ? "All members can see each other's check-ins" 
                        : "Only managers can see members' check-ins"}
                    </p>
                  </div>
                  <div>
                    <Label htmlFor="manager-mobile">Manager Mobile (optional)</Label>
                    <Input
                      id="manager-mobile"
                      value={newManagerMobile}
                      onChange={(e) => setNewManagerMobile(e.target.value)}
                      placeholder="+44 7XXX XXXXXX"
                      data-testid="input-manager-mobile"
                    />
                    <p className="text-xs text-muted-foreground mt-1">
                      If provided, we'll send an SMS invite to this person to become a manager
                    </p>
                  </div>
                  <Button 
                    className="w-full"
                    onClick={() => createCommunityMutation.mutate({ 
                      name: newCommunityName, 
                      description: newCommunityDescription,
                      organisationId: newCommunityOrgId,
                      visibilityMode: newCommunityVisibility,
                      managerMobile: newManagerMobile || undefined
                    })}
                    disabled={!newCommunityName.trim() || !newCommunityOrgId || createCommunityMutation.isPending}
                    data-testid="button-confirm-create-community"
                  >
                    {createCommunityMutation.isPending ? (
                      <Loader2 className="w-4 h-4 animate-spin mr-2" />
                    ) : null}
                    Create Community
                  </Button>
                </div>
              </DialogContent>
            </Dialog>

            <Dialog open={!!showManagerInvite} onOpenChange={() => setShowManagerInvite(null)}>
              <DialogContent>
                <DialogHeader>
                  <DialogTitle>Invite Manager</DialogTitle>
                </DialogHeader>
                <div className="space-y-4">
                  <div>
                    <Label htmlFor="invite-mobile">Mobile Number</Label>
                    <Input
                      id="invite-mobile"
                      value={newManagerMobile}
                      onChange={(e) => setNewManagerMobile(e.target.value)}
                      placeholder="+44 7XXX XXXXXX"
                      data-testid="input-invite-mobile"
                    />
                    <p className="text-xs text-muted-foreground mt-1">
                      We'll send an SMS with a link to claim the manager role
                    </p>
                  </div>
                  <Button 
                    className="w-full"
                    onClick={() => showManagerInvite && sendManagerInviteMutation.mutate({ 
                      communityId: showManagerInvite, 
                      mobile: newManagerMobile 
                    })}
                    disabled={!newManagerMobile.trim() || sendManagerInviteMutation.isPending}
                    data-testid="button-confirm-invite-manager"
                  >
                    {sendManagerInviteMutation.isPending ? (
                      <Loader2 className="w-4 h-4 animate-spin mr-2" />
                    ) : null}
                    Send Invite
                  </Button>
                </div>
              </DialogContent>
            </Dialog>
          </TabsContent>

          <TabsContent value="sms">
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="flex items-center gap-2 text-base">
                  <MessageSquare className="w-4 h-4" />
                  SMS Logs
                </CardTitle>
              </CardHeader>
              <CardContent>
                {loadingSmsLogs ? (
                  <div className="flex items-center justify-center py-8">
                    <Loader2 className="w-6 h-6 animate-spin text-muted-foreground" />
                  </div>
                ) : (
                  <div className="space-y-3">
                    {smsLogs?.map((log) => (
                      <div 
                        key={log.id} 
                        className="p-3 rounded-lg bg-muted/50 space-y-2"
                        data-testid={`sms-log-${log.id}`}
                      >
                        <div className="flex items-center justify-between gap-4 flex-wrap">
                          <div className="flex items-center gap-2">
                            <Badge variant="outline" className="no-default-hover-elevate no-default-active-elevate">
                              {log.type}
                            </Badge>
                            {log.status === "SENT" ? (
                              <Badge className="bg-green-500/20 text-green-700 dark:text-green-400 no-default-hover-elevate no-default-active-elevate">
                                <CheckCircle2 className="w-3 h-3 mr-1" />
                                Sent
                              </Badge>
                            ) : log.status === "FAILED" ? (
                              <Badge className="bg-red-500/20 text-red-700 dark:text-red-400 no-default-hover-elevate no-default-active-elevate">
                                <XCircle className="w-3 h-3 mr-1" />
                                Failed
                              </Badge>
                            ) : (
                              <Badge className="bg-amber-500/20 text-amber-700 dark:text-amber-400 no-default-hover-elevate no-default-active-elevate">
                                <AlertCircle className="w-3 h-3 mr-1" />
                                Pending
                              </Badge>
                            )}
                          </div>
                          <span className="text-xs text-muted-foreground">
                            {format(new Date(log.sentAt), "MMM d, yyyy 'at' h:mm a")}
                          </span>
                        </div>
                        
                        <div className="text-sm">
                          <span className="text-muted-foreground">To: </span>
                          <span className="font-mono">{log.toNumber}</span>
                          {log.userName && (
                            <span className="text-muted-foreground ml-2">({log.userName})</span>
                          )}
                        </div>
                        
                        <p className="text-sm text-muted-foreground line-clamp-2">
                          {log.type === "VERIFY" || log.type === "TEMP_PASSWORD" 
                            ? log.message.replace(/:\s*\S+/g, ": [REDACTED]") 
                            : log.message}
                        </p>
                        
                        {log.errorMessage && (
                          <p className="text-xs text-red-600 dark:text-red-400">
                            Error: {log.errorMessage}
                          </p>
                        )}
                        
                        {log.messageId && (
                          <p className="text-xs text-muted-foreground font-mono">
                            ID: {log.messageId}
                          </p>
                        )}
                      </div>
                    ))}
                    {smsLogs?.length === 0 && (
                      <p className="text-center text-muted-foreground py-4">No SMS logs yet</p>
                    )}
                  </div>
                )}
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="alerts">
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="flex items-center gap-2 text-base">
                  <AlertCircle className="w-4 h-4" />
                  Notification Rules
                </CardTitle>
              </CardHeader>
              <CardContent>
                {loadingRules ? (
                  <div className="flex items-center justify-center py-8">
                    <Loader2 className="w-6 h-6 animate-spin text-muted-foreground" />
                  </div>
                ) : (
                  <div className="space-y-4">
                    <ManualRunPanel />

                    {notificationRules?.map((rule) => (
                      <div
                        key={rule.alertType}
                        className="p-4 rounded-lg bg-muted/50 space-y-3"
                        data-testid={`notification-rule-${rule.alertType}`}
                      >
                        <div className="flex items-center justify-between gap-4">
                          <div>
                            <h4 className="font-medium">
                              {rule.alertType === "DAILY_REMINDER" && "Daily Reminder"}
                              {rule.alertType === "MISSED_CHECKIN" && "Missed Check-in Alert"}
                              {rule.alertType === "RED_ALERT" && "Red Check-in Alert"}
                            </h4>
                            <p className="text-sm text-muted-foreground">
                              {rule.alertType === "DAILY_REMINDER" &&
                                `Sent at ${rule.dailyTimeGmt || "12:00"} UK time${serverTime ? ` (${serverTime.abbreviation} now)` : ""}`}
                              {rule.alertType === "MISSED_CHECKIN" && `After ${rule.thresholdHours || 48} hours`}
                              {rule.alertType === "RED_ALERT" && "Immediate when user checks in as Red"}
                            </p>
                          </div>
                          <div className="flex items-center gap-3">
                            <span className="text-sm text-muted-foreground">
                              {rule.enabled ? "Enabled" : "Disabled"}
                            </span>
                            <Switch
                              checked={rule.enabled}
                              onCheckedChange={(enabled) => 
                                updateRuleMutation.mutate({ 
                                  alertType: rule.alertType, 
                                  updates: { enabled } 
                                })
                              }
                              data-testid={`switch-rule-${rule.alertType}`}
                            />
                          </div>
                        </div>
                        
                        <div className="grid grid-cols-2 gap-4 text-sm">
                          <div>
                            {/* Channels decide whether an alert reaches anyone who
                                isn't already looking at the app. This was display
                                only, so a rule stuck on in-app could not be changed
                                from here even though the API accepts it. */}
                            <Label className="text-xs text-muted-foreground">Channels</Label>
                            <div className="flex items-center gap-4 mt-1">
                              {(["SMS", "IN_APP"] as const).map((channel) => {
                                const active = (rule.channels || "")
                                  .split(",")
                                  .map((c: string) => c.trim())
                                  .filter(Boolean);
                                const isOn = active.includes(channel);
                                return (
                                  <label key={channel} className="flex items-center gap-2 cursor-pointer">
                                    <Checkbox
                                      checked={isOn}
                                      onCheckedChange={(checked) => {
                                        const next = checked === true
                                          ? Array.from(new Set([...active, channel]))
                                          : active.filter((c: string) => c !== channel);
                                        if (next.length === 0) return; // never leave a rule with nowhere to go
                                        updateRuleMutation.mutate({
                                          alertType: rule.alertType,
                                          updates: { channels: next.join(",") },
                                        });
                                      }}
                                      data-testid={`checkbox-channel-${rule.alertType}-${channel}`}
                                    />
                                    <span className="text-xs">{channel === "SMS" ? "Text message" : "In app"}</span>
                                  </label>
                                );
                              })}
                            </div>
                          </div>
                          <div>
                            <Label className="text-xs text-muted-foreground">Recipients</Label>
                            <p className="font-mono text-xs truncate">{rule.recipientGroups}</p>
                          </div>
                        </div>
                        
                        {rule.alertType === "DAILY_REMINDER" && (
                          <div>
                            <Label className="text-xs text-muted-foreground">
                              Daily Time (UK local)
                            </Label>
                            <Input
                              type="time"
                              value={rule.dailyTimeGmt || "12:00"}
                              onChange={(e) => 
                                updateRuleMutation.mutate({ 
                                  alertType: rule.alertType, 
                                  updates: { dailyTimeGmt: e.target.value } 
                                })
                              }
                              className="w-32 mt-1"
                              data-testid="input-daily-time"
                            />
                            {/*
                              Times used to be matched against UTC all year, so a
                              09:00 reminder went out at 10:00 through the summer
                              and had to be adjusted by hand each March and
                              October. They now follow UK local time, and this
                              line says which offset is currently in force.
                            */}
                            <p className="mt-1 text-xs text-muted-foreground">
                              {serverTime
                                ? `UK time now: ${serverTime.ukTime} ${serverTime.abbreviation}. Reminders follow UK local time and adjust for BST automatically.`
                                : "Reminders follow UK local time and adjust for BST automatically."}
                            </p>
                          </div>
                        )}
                        
                        {rule.alertType === "MISSED_CHECKIN" && (
                          <div>
                            <Label className="text-xs text-muted-foreground">Threshold Hours</Label>
                            <Input
                              type="number"
                              value={rule.thresholdHours || 48}
                              onChange={(e) => 
                                updateRuleMutation.mutate({ 
                                  alertType: rule.alertType, 
                                  updates: { thresholdHours: parseInt(e.target.value) } 
                                })
                              }
                              className="w-24 mt-1"
                              min={1}
                              max={168}
                              data-testid="input-threshold-hours"
                            />
                          </div>
                        )}
                      </div>
                    ))}
                    
                    {(!notificationRules || notificationRules.length === 0) && (
                      <p className="text-center text-muted-foreground py-4">
                        No notification rules configured
                      </p>
                    )}
                  </div>
                )}
              </CardContent>
            </Card>

            {/* Message Templates Section */}
            <Card className="mt-4">
              <CardHeader className="pb-2">
                <CardTitle className="flex items-center gap-2 text-base">
                  <MessageSquare className="w-4 h-4" />
                  SMS Message Templates
                </CardTitle>
                <CardDescription className="text-xs">
                  Customize the text messages sent to users. Use placeholders like {"{{userName}}"} for dynamic content.
                </CardDescription>
              </CardHeader>
              <CardContent>
                {loadingTemplates ? (
                  <div className="flex items-center justify-center py-8">
                    <Loader2 className="w-6 h-6 animate-spin text-muted-foreground" />
                  </div>
                ) : (
                  <div className="space-y-4">
                    {messageTemplates?.map((template) => (
                      <div
                        key={template.type}
                        className="p-4 rounded-lg bg-muted/50 space-y-3"
                        data-testid={`message-template-${template.type}`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div>
                            <h4 className="font-medium text-sm">{template.name}</h4>
                            <p className="text-xs text-muted-foreground">{template.description}</p>
                          </div>
                          <Badge variant="outline" className="text-xs">
                            {template.channel}
                          </Badge>
                        </div>
                        
                        {editingTemplate === template.type ? (
                          <div className="space-y-3">
                            <Textarea
                              value={editedTemplateText}
                              onChange={(e) => setEditedTemplateText(e.target.value)}
                              className="min-h-[100px] text-sm"
                              placeholder="Enter message template..."
                              data-testid={`textarea-template-${template.type}`}
                            />
                            {template.placeholders && (() => {
                              try {
                                const placeholdersList = JSON.parse(template.placeholders);
                                return (
                                  <div className="flex flex-wrap gap-1">
                                    <span className="text-xs text-muted-foreground mr-1">Available:</span>
                                    {placeholdersList.map((p: string) => (
                                      <Badge key={p} variant="secondary" className="text-xs">
                                        {`{{${p}}}`}
                                      </Badge>
                                    ))}
                                  </div>
                                );
                              } catch {
                                return null;
                              }
                            })()}
                            <div className="flex gap-2">
                              <Button
                                size="sm"
                                onClick={() => updateTemplateMutation.mutate({ 
                                  type: template.type, 
                                  template: editedTemplateText 
                                })}
                                disabled={updateTemplateMutation.isPending}
                                data-testid={`button-save-template-${template.type}`}
                              >
                                {updateTemplateMutation.isPending && (
                                  <Loader2 className="w-3 h-3 mr-1 animate-spin" />
                                )}
                                Save
                              </Button>
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() => setEditingTemplate(null)}
                                data-testid={`button-cancel-template-${template.type}`}
                              >
                                Cancel
                              </Button>
                              <Button
                                size="sm"
                                variant="ghost"
                                onClick={() => resetTemplateMutation.mutate(template.type)}
                                disabled={resetTemplateMutation.isPending}
                                className="ml-auto text-muted-foreground"
                                data-testid={`button-reset-template-${template.type}`}
                              >
                                {resetTemplateMutation.isPending && (
                                  <Loader2 className="w-3 h-3 mr-1 animate-spin" />
                                )}
                                Reset to Default
                              </Button>
                            </div>
                          </div>
                        ) : (
                          <div className="space-y-2">
                            <p className="text-sm bg-background/50 p-2 rounded border text-muted-foreground">
                              {template.template}
                            </p>
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => {
                                setEditingTemplate(template.type);
                                setEditedTemplateText(template.template);
                              }}
                              data-testid={`button-edit-template-${template.type}`}
                            >
                              Edit Template
                            </Button>
                          </div>
                        )}
                      </div>
                    ))}
                    
                    {(!messageTemplates || messageTemplates.length === 0) && (
                      <p className="text-center text-muted-foreground py-4">
                        No message templates configured
                      </p>
                    )}
                  </div>
                )}
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="revenue">
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-base">Revenue Overview</CardTitle>
              </CardHeader>
              <CardContent>
                {loadingStats ? (
                  <div className="flex items-center justify-center py-8">
                    <Loader2 className="w-6 h-6 animate-spin text-muted-foreground" />
                  </div>
                ) : (
                  <div className="space-y-4">
                    <div className="grid grid-cols-2 gap-3">
                      <div className="p-3 bg-blue-500/10 rounded-lg text-center">
                        <p className="text-2xl font-bold text-blue-600">{stats?.trialSubscriptions}</p>
                        <p className="text-xs text-muted-foreground">Trialling</p>
                      </div>
                      <div className="p-3 bg-green-500/10 rounded-lg text-center">
                        <p className="text-2xl font-bold text-green-600">{stats?.activeSubscriptions}</p>
                        <p className="text-xs text-muted-foreground">Paying Users</p>
                      </div>
                    </div>
                    
                    <div className="p-4 bg-muted/50 rounded-lg text-center">
                      <p className="text-xs text-muted-foreground mb-1">Estimated Monthly Revenue</p>
                      <p className="text-2xl font-bold text-foreground">
                        £{(stats?.estimatedMonthlyRevenue ?? 0).toFixed(2)}
                      </p>
                      <p className="text-xs text-muted-foreground mt-1">
                        £{(stats?.estimatedAnnualRevenue ?? 0).toFixed(2)} a year across{" "}
                        {stats?.activeSubscriptions} paying{" "}
                        {stats?.activeSubscriptions === 1 ? "subscription" : "subscriptions"}
                      </p>
                    </div>

                    {/*
                      Revenue used to be activeSubscriptions x £2 — a price
                      retired long before the move to £24.99 — on both this tab
                      and the header card. It is now derived per plan, so the
                      breakdown below adds up to the figure above.
                    */}
                    {stats?.revenueByPlan && stats.revenueByPlan.length > 0 && (
                      <div className="p-4 border rounded-lg">
                        <h4 className="font-medium mb-2">Where it comes from</h4>
                        <div className="space-y-1">
                          {stats.revenueByPlan.map((row) => (
                            <div
                              key={row.plan}
                              className="flex items-center justify-between text-sm"
                              data-testid={`revenue-plan-${row.plan}`}
                            >
                              <span className="text-muted-foreground">
                                {row.count} x {row.plan}
                              </span>
                              <span className="font-medium">£{row.annual.toFixed(2)}/yr</span>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    <div className="p-4 border rounded-lg">
                      <h4 className="font-medium mb-2">Trial Conversion</h4>
                      <div className="flex items-center gap-4">
                        <div className="flex-1 h-3 bg-muted rounded-full overflow-hidden">
                          <div
                            className="h-full bg-primary"
                            style={{ width: `${Math.min(stats?.trialConversionRate ?? 0, 100)}%` }}
                          />
                        </div>
                        <span className="text-sm font-medium">
                          {(stats?.trialConversionRate ?? 0).toFixed(1)}%
                        </span>
                      </div>
                      <p className="mt-2 text-xs text-muted-foreground">
                        Paying as a share of everyone currently paying or trialling. Signup
                        conversion — paying as a share of all {stats?.totalUsers} registered
                        users — is {(stats?.signupConversionRate ?? 0).toFixed(1)}%.
                      </p>
                    </div>

                    <div className="rounded-lg border border-amber-500/40 bg-amber-500/5 p-3">
                      <p className="text-xs text-muted-foreground">
                        <span className="font-medium text-foreground">An estimate.</span>{" "}
                        Calculated from subscription records at list price, before store
                        commission, tax, refunds and promotional pricing. For real money, use
                        RevenueCat, App Store Connect and Play Console.
                      </p>
                    </div>
                  </div>
                )}
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="discounts">
            <DiscountCodesTab />
          </TabsContent>

          <TabsContent value="settings">
            <SystemSettingsTab />
          </TabsContent>
        </Tabs>
      </main>

      <EditUserDialog
        key={editingUser?.id ?? "none"}
        user={editingUser}
        onClose={() => setEditingUser(null)}
      />

      <DeleteUserDialog
        user={deletingUser}
        onClose={() => setDeletingUser(null)}
        onConfirm={(userId) => deleteUserMutation.mutate(userId)}
        isDeleting={deleteUserMutation.isPending}
      />
    </div>
  );
}

// Discount codes management tab component
function DiscountCodesTab() {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const { data: discountCodes, isLoading } = useQuery<DiscountCode[]>({
    queryKey: ["/api/admin/discount-codes"],
  });

  const toggleMutation = useMutation({
    mutationFn: async ({ id, isActive }: { id: string; isActive: boolean }) => {
      const res = await apiRequest("PATCH", `/api/admin/discount-codes/${id}`, { isActive });
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/admin/discount-codes"] });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: string) => {
      const res = await apiRequest("DELETE", `/api/admin/discount-codes/${id}`);
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/admin/discount-codes"] });
      toast({ title: "Discount code deleted" });
    },
  });

  const syncStripeMutation = useMutation({
    mutationFn: async (id: string) => {
      const res = await apiRequest("POST", `/api/admin/discount-codes/${id}/sync-stripe`);
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || data.details || "Failed to sync to Stripe");
      }
      return data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/admin/discount-codes"] });
      toast({ title: "Synced to Stripe", description: "Discount code is now active in Stripe" });
    },
    onError: (error: Error) => {
      toast({ title: "Sync failed", description: error.message, variant: "destructive" });
    },
  });

  return (
    <Card>
      <CardHeader className="pb-2">
        <div className="flex items-center justify-between">
          <CardTitle className="text-base">Discount Codes</CardTitle>
          <Badge variant="outline" className="text-muted-foreground">
            Legacy
          </Badge>
        </div>
      </CardHeader>
      <CardContent>
        {/*
          Creation is closed off rather than left as a form that accepts input
          and produces nothing. Codes are only ever applied inside the Stripe
          checkout webhook, and web purchasing has been retired — RevenueCat
          never sees them, so a new code here would reduce nobody's price.
          Existing codes stay listed and manageable for grandfathered Stripe
          subscribers.
        */}
        <div className="mb-4 rounded-lg border border-amber-500/40 bg-amber-500/5 p-3">
          <div className="flex items-start gap-2">
            <AlertTriangle className="mt-0.5 h-4 w-4 flex-shrink-0 text-amber-600" />
            <div className="space-y-2 text-xs">
              <p className="font-medium text-foreground">
                These codes no longer affect what anyone pays.
              </p>
              <p className="text-muted-foreground">
                Discount codes only ever applied to Stripe web checkout, which has been
                retired. Subscriptions are now in-app purchases through the App Store and
                Play Store via RevenueCat, which never sees these codes. Creating new ones
                is disabled because they would do nothing.
              </p>
              <p className="text-muted-foreground">
                <span className="font-medium text-foreground">To run a promotion:</span> use
                promotional offers in App Store Connect and promo codes in Google Play
                Console. <span className="font-medium text-foreground">For one person:</span>{" "}
                set their trial end date forward in the Users tab.
              </p>
              <p className="text-muted-foreground">
                The codes below are kept for the few grandfathered Stripe subscribers who
                still have live ones. Leave them alone unless you know otherwise.
              </p>
            </div>
          </div>
        </div>

        {isLoading ? (
          <div className="flex items-center justify-center py-8">
            <Loader2 className="w-6 h-6 animate-spin text-muted-foreground" />
          </div>
        ) : discountCodes && discountCodes.length > 0 ? (
          <div className="space-y-3">
            {discountCodes.map((code) => (
              <div key={code.id} className="flex items-center justify-between p-3 border rounded-lg">
                <div className="flex-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-mono font-medium">{code.code}</span>
                    <Badge variant={code.isActive ? "default" : "secondary"}>
                      {code.percentOff}% off
                    </Badge>
                    {!code.isActive && (
                      <Badge variant="outline" className="text-muted-foreground">
                        Inactive
                      </Badge>
                    )}
                    {code.stripePromotionCodeId ? (
                      <Badge variant="outline" className="text-green-600 border-green-600">
                        Stripe synced
                      </Badge>
                    ) : (
                      <Badge variant="outline" className="text-orange-600 border-orange-600">
                        <CloudOff className="w-3 h-3 mr-1" />
                        Not synced
                      </Badge>
                    )}
                  </div>
                  <div className="text-xs text-muted-foreground mt-1">
                    Used: {code.usedCount}{code.maxUses ? ` / ${code.maxUses}` : ""}
                    {code.validUntil && ` | Expires: ${format(new Date(code.validUntil), "dd MMM yyyy")}`}
                    {code.description && ` | ${code.description}`}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  {!code.stripePromotionCodeId && (
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => syncStripeMutation.mutate(code.id)}
                      disabled={syncStripeMutation.isPending}
                      data-testid={`button-sync-stripe-${code.id}`}
                    >
                      <RefreshCw className={`w-4 h-4 mr-1 ${syncStripeMutation.isPending ? 'animate-spin' : ''}`} />
                      Sync to Stripe
                    </Button>
                  )}
                  <Switch
                    checked={code.isActive}
                    onCheckedChange={(checked) => toggleMutation.mutate({ id: code.id, isActive: checked })}
                    disabled={toggleMutation.isPending}
                    data-testid={`switch-discount-${code.id}`}
                  />
                  <Button
                    variant="ghost"
                    size="icon"
                    onClick={() => deleteMutation.mutate(code.id)}
                    disabled={deleteMutation.isPending}
                    data-testid={`button-delete-discount-${code.id}`}
                  >
                    <Trash2 className="w-4 h-4 text-destructive" />
                  </Button>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="text-center py-8 text-muted-foreground">
            <p>No discount codes</p>
            <p className="text-sm">
              None were ever created, or they have all been removed. Nothing to do here.
            </p>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

interface DiscountCode {
  id: string;
  code: string;
  percentOff: number;
  description: string | null;
  maxUses: number | null;
  usedCount: number;
  validFrom: string | null;
  validUntil: string | null;
  isActive: boolean;
  stripePromotionCodeId: string | null;
  stripeCouponId: string | null;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

// System settings management tab component
interface AdminAccount {
  id: string;
  firstName: string;
  lastName: string;
  mobile: string;
  username: string;
  isCurrentUser: boolean;
  usingLegacyDefaultPassword: boolean;
}

/**
 * Admin access: who holds it, and changing your own password.
 *
 * The server used to rewrite the admin password back to a hard-coded constant on
 * every restart, so it could not be changed and was published in the repository.
 * That reseeding is gone; this is the console side of it — a real change-password
 * flow, plus a list of admin accounts, which nothing else shows because admins
 * are filtered out of the user list to keep them out of the statistics.
 */
function AdminAccessSection() {
  const { toast } = useToast();
  const queryClient = useQueryClient();

  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [demoting, setDemoting] = useState<AdminAccount | null>(null);

  const { data: admins, isLoading } = useQuery<AdminAccount[]>({
    queryKey: ["/api/admin/admins"],
  });

  const changePasswordMutation = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("POST", "/api/admin/change-password", {
        currentPassword,
        newPassword,
      });
      return res.json();
    },
    onSuccess: () => {
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      queryClient.invalidateQueries({ queryKey: ["/api/admin/admins"] });
      toast({
        title: "Password changed",
        description: "It will not be reset by a deploy. Store it in your password manager.",
      });
    },
    onError: (err: any) => {
      toast({
        title: "Couldn't change password",
        description: err?.message || "Please try again.",
        variant: "destructive",
      });
    },
  });

  const demoteMutation = useMutation({
    mutationFn: async (id: string) => {
      const res = await apiRequest("POST", `/api/admin/admins/${id}/demote`);
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/admin/admins"] });
      queryClient.invalidateQueries({ queryKey: ["/api/admin/users"] });
      setDemoting(null);
      toast({ title: "Admin access removed" });
    },
    onError: (err: any) => {
      toast({
        title: "Couldn't remove admin access",
        description: err?.message || "Please try again.",
        variant: "destructive",
      });
    },
  });

  const tooShort = newPassword.length > 0 && newPassword.length < 12;
  const mismatch = confirmPassword.length > 0 && newPassword !== confirmPassword;
  const canSubmit =
    currentPassword.length > 0 &&
    newPassword.length >= 12 &&
    newPassword === confirmPassword &&
    !changePasswordMutation.isPending;

  const anyLegacy = admins?.some((a) => a.usingLegacyDefaultPassword);

  return (
    <div className="space-y-4 border-t pt-6">
      <div className="flex items-center gap-2">
        <KeyRound className="h-4 w-4" />
        <Label className="text-sm font-medium">Admin access</Label>
      </div>

      {anyLegacy && (
        <div
          className="rounded-lg border border-destructive/40 bg-destructive/5 p-3"
          data-testid="warning-legacy-admin-password"
        >
          <div className="flex items-start gap-2">
            <AlertTriangle className="mt-0.5 h-4 w-4 flex-shrink-0 text-destructive" />
            <div className="space-y-1 text-xs">
              <p className="font-medium text-destructive">
                An admin account still uses the old default password
              </p>
              <p className="text-muted-foreground">
                That password was published in the repository and should be treated as
                known. Change it below now.
              </p>
            </div>
          </div>
        </div>
      )}

      <div className="space-y-2">
        <p className="text-sm text-muted-foreground">Platform admins</p>
        {isLoading ? (
          <div className="flex justify-center py-3">
            <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
          </div>
        ) : (
          <div className="space-y-2">
            {admins?.map((admin) => (
              <div
                key={admin.id}
                className="flex items-center justify-between gap-2 rounded-lg bg-muted/50 p-3"
                data-testid={`admin-row-${admin.id}`}
              >
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium">
                    {admin.firstName} {admin.lastName}
                    {admin.isCurrentUser && (
                      <span className="ml-2 text-xs text-muted-foreground">(you)</span>
                    )}
                  </p>
                  <p className="truncate text-xs text-muted-foreground">
                    {admin.username}
                    {admin.usingLegacyDefaultPassword && " — default password"}
                  </p>
                </div>
                {!admin.isCurrentUser && admin.username !== "admin" && (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => setDemoting(admin)}
                    disabled={demoteMutation.isPending}
                    data-testid={`button-demote-${admin.id}`}
                  >
                    Remove
                  </Button>
                )}
              </div>
            ))}
          </div>
        )}
        <p className="text-xs text-muted-foreground">
          To add another admin, open them in the Users tab and set their role to Platform
          Admin. They need a verified mobile number.
        </p>
      </div>

      <div className="space-y-3 rounded-lg border p-3">
        <p className="text-sm font-medium">Change your password</p>
        <div>
          <Label htmlFor="current-password" className="text-xs text-muted-foreground">
            Current password
          </Label>
          <Input
            id="current-password"
            type="password"
            autoComplete="current-password"
            value={currentPassword}
            onChange={(e) => setCurrentPassword(e.target.value)}
            data-testid="input-current-password"
          />
        </div>
        <div>
          <Label htmlFor="new-password" className="text-xs text-muted-foreground">
            New password (at least 12 characters)
          </Label>
          <Input
            id="new-password"
            type="password"
            autoComplete="new-password"
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            data-testid="input-new-password"
          />
          {tooShort && (
            <p className="mt-1 text-xs text-destructive">
              Too short — use at least 12 characters.
            </p>
          )}
        </div>
        <div>
          <Label htmlFor="confirm-password" className="text-xs text-muted-foreground">
            Confirm new password
          </Label>
          <Input
            id="confirm-password"
            type="password"
            autoComplete="new-password"
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            data-testid="input-confirm-password"
          />
          {mismatch && (
            <p className="mt-1 text-xs text-destructive">These don't match.</p>
          )}
        </div>
        <Button
          size="sm"
          onClick={() => changePasswordMutation.mutate()}
          disabled={!canSubmit}
          data-testid="button-change-password"
        >
          {changePasswordMutation.isPending && (
            <Loader2 className="mr-2 h-4 w-4 animate-spin" />
          )}
          Change password
        </Button>
        <p className="text-xs text-muted-foreground">
          There is no password reset by SMS for the admin account — its mobile number is a
          placeholder. If you lose this password, recovery needs a Railway login: set
          ADMIN_PASSWORD and ADMIN_PASSWORD_RESET=true, redeploy once, then remove
          ADMIN_PASSWORD_RESET.
        </p>
      </div>

      <Dialog open={!!demoting} onOpenChange={(open) => { if (!open) setDemoting(null); }}>
        <DialogContent data-testid="dialog-demote-admin">
          <DialogHeader>
            <DialogTitle>Remove admin access?</DialogTitle>
            <DialogDescription className="pt-2">
              {demoting?.firstName} {demoting?.lastName} will lose access to this console and
              become an ordinary Individual account. Their own data is untouched, and you can
              promote them again from the Users tab.
            </DialogDescription>
          </DialogHeader>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outline" onClick={() => setDemoting(null)}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              onClick={() => demoting && demoteMutation.mutate(demoting.id)}
              disabled={demoteMutation.isPending}
              data-testid="button-confirm-demote"
            >
              {demoteMutation.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Remove access
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}

const EXPORT_DATASETS = [
  { key: "users", label: "Users", detail: "Profiles with subscription status" },
  { key: "check-ins", label: "Check-ins", detail: "Every check-in, including notes" },
  { key: "subscriptions", label: "Subscriptions", detail: "Plans, status, store and dates" },
  { key: "organisations", label: "Organisations", detail: "Customers and invite codes" },
  { key: "communities", label: "Communities", detail: "Groups, visibility and codes" },
  { key: "sms-logs", label: "SMS log", detail: "Last 10,000 messages sent" },
  { key: "connections", label: "Connections", detail: "Who is connected to whom" },
];

/**
 * CSV and full-backup downloads.
 *
 * Nothing could be got out of the console before, so every extraction — a
 * support question, a subject access request, a snapshot before a risky change
 * — meant asking a developer to run a database query.
 */
function DataExportSection() {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [busy, setBusy] = useState<string | null>(null);

  const download = async (key: string, url: string, fallbackName: string) => {
    setBusy(key);
    try {
      await downloadAuthenticatedFile(url, fallbackName);
      // The backup timestamp is what the wipe checks, so refresh it after one.
      queryClient.invalidateQueries({ queryKey: ["/api/admin/backup-status"] });
      toast({
        title: "Download started",
        description: "This file holds private data. Store it somewhere safe.",
      });
    } catch (err: any) {
      toast({
        title: "Export failed",
        description: err?.message || "Please try again.",
        variant: "destructive",
      });
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="space-y-3 border-t pt-6">
      <div className="flex items-center gap-2">
        <Download className="h-4 w-4" />
        <Label className="text-sm font-medium">Export</Label>
      </div>
      <p className="text-sm text-muted-foreground">
        Download data as CSV, or take a full backup. Exports contain names, phone numbers
        and private check-in notes, and are not encrypted — treat them accordingly and
        delete them when you're done.
      </p>

      <div className="grid gap-2">
        {EXPORT_DATASETS.map((dataset) => (
          <div
            key={dataset.key}
            className="flex items-center justify-between gap-2 rounded-lg bg-muted/50 p-3"
          >
            <div className="min-w-0">
              <p className="text-sm font-medium">{dataset.label}</p>
              <p className="truncate text-xs text-muted-foreground">{dataset.detail}</p>
            </div>
            <Button
              size="sm"
              variant="outline"
              onClick={() =>
                download(
                  dataset.key,
                  `/api/admin/export/${dataset.key}.csv`,
                  `check-in-${dataset.key}.csv`
                )
              }
              disabled={busy !== null}
              data-testid={`button-export-${dataset.key}`}
            >
              {busy === dataset.key ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Download className="h-4 w-4" />
              )}
            </Button>
          </div>
        ))}
      </div>

      <div className="rounded-lg border p-3">
        <p className="text-sm font-medium">Full backup (JSON)</p>
        <p className="mb-2 text-xs text-muted-foreground">
          Everything Clear All User Data would delete, in one file. Passwords are excluded.
          Take one of these before any destructive change.
        </p>
        <Button
          size="sm"
          onClick={() =>
            download("backup", "/api/admin/export/backup.json", "check-in-backup.json")
          }
          disabled={busy !== null}
          data-testid="button-export-backup"
        >
          {busy === "backup" ? (
            <Loader2 className="mr-2 h-4 w-4 animate-spin" />
          ) : (
            <Download className="mr-2 h-4 w-4" />
          )}
          Download backup
        </Button>
      </div>
    </div>
  );
}

function SystemSettingsTab() {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [showClearDataDialog, setShowClearDataDialog] = useState(false);
  const [confirmText, setConfirmText] = useState("");
  const [skipBackup, setSkipBackup] = useState(false);

  const { data: settings, isLoading } = useQuery<{ key: string; value: string }[]>({
    queryKey: ["/api/admin/system-settings"],
  });

  const defaultTheme = settings?.find(s => s.key === "default_theme")?.value || "system";

  const updateThemeMutation = useMutation({
    mutationFn: async (theme: string) => {
      const res = await apiRequest("PUT", "/api/admin/system-settings/default_theme", { value: theme });
      if (!res.ok) {
        const data = await res.json();
        throw new Error(data.error || "Failed to update theme");
      }
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/admin/system-settings"] });
      toast({
        title: "Default theme updated",
        description: "New users will see this theme by default.",
      });
    },
    onError: (error: Error) => {
      toast({
        title: "Failed to update theme",
        description: error.message,
        variant: "destructive",
      });
    },
  });

  const { data: backupStatus } = useQuery<{
    lastBackupAt: string | null;
    ageMs: number | null;
    isFresh: boolean;
  }>({
    queryKey: ["/api/admin/backup-status"],
  });

  const clearDataMutation = useMutation({
    mutationFn: async () => {
      // skipBackup is sent only when the admin has explicitly ticked the box
      // saying there is nothing here worth keeping.
      const res = await apiRequest("POST", "/api/admin/clear-user-data", {
        skipBackup: skipBackup,
      });
      if (!res.ok) {
        const data = await res.json();
        throw new Error(data.error || "Failed to clear data");
      }
      return res.json();
    },
    onSuccess: (data: { deletedUsers: number }) => {
      queryClient.invalidateQueries();
      toast({
        title: "User data cleared",
        description: `Deleted ${data.deletedUsers} user(s) and all related data.`,
      });
      setShowClearDataDialog(false);
      setConfirmText("");
      setSkipBackup(false);
    },
    onError: (error: Error) => {
      toast({
        title: "Failed to clear data",
        description: error.message,
        variant: "destructive",
      });
    },
  });

  if (isLoading) {
    return (
      <div className="flex items-center justify-center py-8">
        <Loader2 className="w-6 h-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-base">System Settings</CardTitle>
        <CardDescription>Configure app-wide defaults</CardDescription>
      </CardHeader>
      <CardContent className="space-y-6">
        <div className="space-y-3">
          <Label className="text-sm font-medium">Default Theme</Label>
          <p className="text-sm text-muted-foreground">
            The theme new users will see when they first visit the app (before setting their own preference)
          </p>
          <div className="flex gap-2">
            <Button
              variant={defaultTheme === "system" ? "default" : "outline"}
              size="sm"
              onClick={() => updateThemeMutation.mutate("system")}
              disabled={updateThemeMutation.isPending}
              data-testid="button-theme-system"
            >
              System
            </Button>
            <Button
              variant={defaultTheme === "light" ? "default" : "outline"}
              size="sm"
              onClick={() => updateThemeMutation.mutate("light")}
              disabled={updateThemeMutation.isPending}
              data-testid="button-theme-light"
            >
              Light
            </Button>
            <Button
              variant={defaultTheme === "dark" ? "default" : "outline"}
              size="sm"
              onClick={() => updateThemeMutation.mutate("dark")}
              disabled={updateThemeMutation.isPending}
              data-testid="button-theme-dark"
            >
              Dark
            </Button>
          </div>
          <p className="text-xs text-muted-foreground">
            Current default: <span className="font-medium capitalize">{defaultTheme}</span>
          </p>
        </div>

        <AdminAccessSection />

        <DataExportSection />

        {/* Danger Zone */}
        <div className="border-t pt-6 space-y-3">
          <div className="flex items-center gap-2 text-destructive">
            <AlertTriangle className="w-4 h-4" />
            <Label className="text-sm font-medium text-destructive">Danger Zone</Label>
          </div>
          <p className="text-sm text-muted-foreground">
            These actions are destructive and cannot be undone. Please proceed with caution.
          </p>
          
          <Dialog open={showClearDataDialog} onOpenChange={setShowClearDataDialog}>
            <DialogTrigger asChild>
              <Button 
                variant="destructive" 
                size="sm"
                data-testid="button-clear-user-data"
              >
                <Trash2 className="w-4 h-4 mr-2" />
                Clear All User Data
              </Button>
            </DialogTrigger>
            <DialogContent>
              <DialogHeader>
                <DialogTitle className="text-destructive flex items-center gap-2">
                  <AlertTriangle className="w-5 h-5" />
                  Clear All User Data
                </DialogTitle>
                <DialogDescription className="pt-2 space-y-2">
                  <p>This will permanently delete:</p>
                  <ul className="list-disc list-inside text-sm space-y-1">
                    <li>All user accounts (except admin)</li>
                    <li>All check-ins and care gestures</li>
                    <li>All personal connections</li>
                    <li>All subscriptions and billing data</li>
                    <li>All notifications and activity</li>
                    <li>All invites and verification codes</li>
                  </ul>
                  <p className="font-medium pt-2">This action cannot be undone!</p>
                </DialogDescription>
              </DialogHeader>
              <div className="space-y-4 pt-4">
                {/*
                  The wipe used to run with no backup, no export and no recovery.
                  It now requires a full backup taken in the last hour, unless
                  the admin explicitly states there is nothing worth keeping.
                */}
                <div
                  className={`rounded-lg border p-3 ${
                    backupStatus?.isFresh
                      ? "border-green-600/40 bg-green-500/5"
                      : "border-destructive/40 bg-destructive/5"
                  }`}
                  data-testid="backup-gate"
                >
                  <div className="flex items-start gap-2">
                    {backupStatus?.isFresh ? (
                      <CheckCircle2 className="mt-0.5 h-4 w-4 flex-shrink-0 text-green-600" />
                    ) : (
                      <AlertTriangle className="mt-0.5 h-4 w-4 flex-shrink-0 text-destructive" />
                    )}
                    <div className="min-w-0 space-y-2 text-xs">
                      {backupStatus?.isFresh ? (
                        <p className="font-medium text-foreground">
                          Recent backup taken{" "}
                          {backupStatus.lastBackupAt &&
                            format(new Date(backupStatus.lastBackupAt), "d MMM yyyy 'at' HH:mm")}
                          .
                        </p>
                      ) : (
                        <>
                          <p className="font-medium text-destructive">
                            {backupStatus?.lastBackupAt
                              ? "The last backup is too old to cover this wipe."
                              : "No backup has been taken."}
                          </p>
                          <p className="text-muted-foreground">
                            Download one from Export above, then come back. A backup counts
                            for one hour.
                          </p>
                        </>
                      )}
                      <label className="flex items-start gap-2 pt-1">
                        <Checkbox
                          checked={skipBackup}
                          onCheckedChange={(checked) => setSkipBackup(checked === true)}
                          data-testid="checkbox-skip-backup"
                        />
                        <span className="text-muted-foreground">
                          This is test data. Wipe it without a backup.
                        </span>
                      </label>
                    </div>
                  </div>
                </div>

                <div className="space-y-2">
                  <Label htmlFor="confirm-delete">Type "DELETE ALL" to confirm</Label>
                  <Input
                    id="confirm-delete"
                    value={confirmText}
                    onChange={(e) => setConfirmText(e.target.value)}
                    placeholder="DELETE ALL"
                    data-testid="input-confirm-delete"
                  />
                </div>
                <div className="flex gap-2 justify-end">
                  <Button 
                    variant="outline" 
                    onClick={() => {
                      setShowClearDataDialog(false);
                      setConfirmText("");
                      setSkipBackup(false);
                    }}
                    data-testid="button-cancel-clear"
                  >
                    Cancel
                  </Button>
                  <Button
                    variant="destructive"
                    onClick={() => clearDataMutation.mutate()}
                    disabled={
                      confirmText !== "DELETE ALL" ||
                      clearDataMutation.isPending ||
                      (!backupStatus?.isFresh && !skipBackup)
                    }
                    data-testid="button-confirm-clear"
                  >
                    {clearDataMutation.isPending && (
                      <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                    )}
                    Delete All Data
                  </Button>
                </div>
              </div>
            </DialogContent>
          </Dialog>
        </div>
      </CardContent>
    </Card>
  );
}
