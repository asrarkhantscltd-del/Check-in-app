import { Wrench } from "lucide-react";
import { Card } from "@/components/ui/card";

export default function MaintenancePage() {
  return (
    <div className="min-h-screen bg-background flex items-center justify-center p-4">
      <Card className="max-w-md w-full p-8 text-center">
        <div className="flex justify-center mb-6">
          <div className="w-16 h-16 rounded-full bg-muted flex items-center justify-center">
            <Wrench className="w-8 h-8 text-muted-foreground" />
          </div>
        </div>
        <h1 className="text-2xl font-headline font-bold text-foreground mb-3" data-testid="text-maintenance-title">
          We'll be back soon
        </h1>
        <p className="text-muted-foreground mb-4" data-testid="text-maintenance-message">
          Check-In is currently undergoing scheduled maintenance. We're working to improve things for you and will be back shortly.
        </p>
        <p className="text-sm text-muted-foreground">
          Thank you for your patience.
        </p>
      </Card>
    </div>
  );
}
