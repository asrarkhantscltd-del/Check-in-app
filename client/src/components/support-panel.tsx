import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Phone, Heart, X } from "lucide-react";
import { Link } from "wouter";

interface SupportPanelProps {
  onClose: () => void;
}

export function SupportPanel({ onClose }: SupportPanelProps) {
  return (
    <div className="fixed inset-0 bg-black/50 z-50 flex items-end sm:items-center justify-center p-4 pb-24">
      <Card className="w-full max-w-md p-6 animate-in slide-in-from-bottom-4 duration-200">
        <div className="flex items-start justify-between mb-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-full bg-checkin-red/10 flex items-center justify-center">
              <Heart className="w-5 h-5 text-checkin-red" />
            </div>
            <div>
              <h2 className="font-semibold text-lg">We're here for you</h2>
              <p className="text-sm text-muted-foreground">It takes courage to reach out</p>
            </div>
          </div>
          <Button
            size="icon"
            variant="ghost"
            onClick={onClose}
            data-testid="button-close-support"
          >
            <X className="w-5 h-5" />
          </Button>
        </div>

        <div className="space-y-4">
          <p className="text-sm text-muted-foreground">
            Checking in as struggling doesn't mean there's an emergency. Your trusted 
            connections will be notified so they can reach out when you're ready.
          </p>

          <div className="bg-muted/50 rounded-lg p-4">
            <h3 className="text-sm font-medium mb-2">Try a grounding exercise</h3>
            <p className="text-sm text-muted-foreground">
              Take a slow breath in for 4 seconds, hold for 4 seconds, 
              and breathe out for 4 seconds. Repeat 3 times.
            </p>
          </div>

          <div className="flex flex-col gap-2">
            <Link href="/helplines">
              <Button className="w-full" variant="outline" data-testid="button-view-helplines">
                <Phone className="w-4 h-4 mr-2" />
                View helplines
              </Button>
            </Link>
            <Button onClick={onClose} className="w-full" data-testid="button-continue">
              Continue
            </Button>
          </div>

          <p className="text-xs text-muted-foreground text-center">
            Check-In is not a crisis service. If you're in immediate danger, please call emergency services.
          </p>
        </div>
      </Card>
    </div>
  );
}
