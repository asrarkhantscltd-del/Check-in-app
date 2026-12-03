import { useQuery } from "@tanstack/react-query";
import { FeedCard } from "@/components/feed-card";
import { FeedCardSkeleton } from "@/components/loading-skeleton";
import { EmptyState } from "@/components/empty-state";
import { CheckInDetail } from "@/components/check-in-detail";
import { Users, RefreshCw, UserPlus } from "lucide-react";
import { Logo } from "@/components/logo";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/lib/auth-context";
import type { FeedItem, CheckInStatus } from "@shared/schema";
import { useState, useMemo } from "react";
import { Link } from "wouter";
import { NotificationInbox } from "@/components/notification-inbox";

type FilterOption = "ALL" | CheckInStatus;

export default function FeedPage() {
  const { user } = useAuth();
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [filter, setFilter] = useState<FilterOption>("ALL");
  const [selectedItem, setSelectedItem] = useState<FeedItem | null>(null);
  const [detailOpen, setDetailOpen] = useState(false);

  const { data: feedItems, isLoading, refetch } = useQuery<FeedItem[]>({
    queryKey: ["/api/feed"],
    enabled: !!user,
  });

  const filteredItems = useMemo(() => {
    if (!feedItems) return [];
    if (filter === "ALL") return feedItems;
    return feedItems.filter(item => item.checkIn?.status === filter);
  }, [feedItems, filter]);

  const handleRefresh = async () => {
    setIsRefreshing(true);
    await refetch();
    setIsRefreshing(false);
  };

  const filterButtons: { label: string; value: FilterOption; color?: string }[] = [
    { label: "All", value: "ALL" },
    { label: "Great", value: "GREEN", color: "bg-checkin-green" },
    { label: "OK", value: "AMBER", color: "bg-checkin-amber" },
    { label: "Support", value: "RED", color: "bg-checkin-red" },
  ];

  return (
    <div className="min-h-screen bg-background pb-20 pt-4">
      <div className="max-w-md mx-auto px-4">
        <div className="flex items-center justify-between mb-4">
          <Logo size="sm" />
          <div className="flex items-center gap-2">
            <NotificationInbox />
            <Button
              size="icon"
              variant="ghost"
              onClick={handleRefresh}
              disabled={isRefreshing}
              data-testid="button-refresh-feed"
            >
              <RefreshCw className={`w-5 h-5 ${isRefreshing ? "animate-spin" : ""}`} />
            </Button>
            <Link href="/invite">
              <Button size="icon" variant="ghost" data-testid="button-invite-connection">
                <UserPlus className="w-5 h-5" />
              </Button>
            </Link>
          </div>
        </div>
        <h1 className="text-2xl font-headline font-bold text-foreground mb-4">Feed</h1>

        <div className="flex gap-2 mb-6 overflow-x-auto">
          {filterButtons.map((btn) => (
            <Button
              key={btn.value}
              variant={filter === btn.value ? "default" : "outline"}
              size="sm"
              onClick={() => setFilter(btn.value)}
              className="gap-1.5 text-xs whitespace-nowrap flex-shrink-0 rounded-full"
              data-testid={`button-filter-${btn.value.toLowerCase()}`}
            >
              {btn.color && (
                <span className={`w-2 h-2 rounded-full ${btn.color}`} />
              )}
              {btn.label}
            </Button>
          ))}
        </div>

        {isLoading ? (
          <div className="space-y-3">
            {[1, 2, 3, 4].map((i) => (
              <FeedCardSkeleton key={i} />
            ))}
          </div>
        ) : filteredItems.length > 0 ? (
          <div className="space-y-3">
            {filteredItems.map((item) => (
              <FeedCard 
                key={`${item.user.id}-${item.checkIn?.id ?? 'no-checkin'}`} 
                item={item}
                onClick={() => {
                  if (item.checkIn) {
                    setSelectedItem(item);
                    setDetailOpen(true);
                  }
                }}
              />
            ))}
          </div>
        ) : filter !== "ALL" && feedItems && feedItems.length > 0 ? (
          <EmptyState
            icon={Users}
            title="No matching check-ins"
            description={`No connections have checked in as "${filter === "GREEN" ? "Great" : filter === "AMBER" ? "OK" : "Support"}" recently.`}
          />
        ) : (
          <EmptyState
            icon={Users}
            title="No Check Ins yet from your Connections"
            description="When your connections check in, you'll see how they're doing here."
          />
        )}
      </div>

      <CheckInDetail
        item={selectedItem}
        open={detailOpen}
        onOpenChange={setDetailOpen}
      />
    </div>
  );
}
