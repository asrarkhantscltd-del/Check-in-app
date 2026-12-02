import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Phone, ExternalLink } from "lucide-react";
import { openExternalLink } from "@/lib/capacitor";

interface HelplineCardProps {
  name: string;
  description: string;
  phone: string;
  url?: string | null;
}

export function HelplineCard({ name, description, phone, url }: HelplineCardProps) {
  const handleCall = () => {
    // Only call if it looks like a phone number (starts with digit or '+')
    const cleanPhone = phone.replace(/\s/g, "");
    if (/^[\d+]/.test(cleanPhone)) {
      window.location.href = `tel:${cleanPhone}`;
    }
  };

  const handleWebsite = () => {
    if (url) {
      // Use the Capacitor-safe opener: raw window.open does nothing inside the
      // native app's webview, so on a phone this button appeared to do nothing.
      void openExternalLink(url);
    }
  };

  const isCallable = /^[\d+]/.test(phone.replace(/\s/g, ""));

  return (
    <Card className="p-4" data-testid={`helpline-${name.toLowerCase().replace(/\s/g, "-")}`}>
      <div className="flex items-start justify-between gap-4">
        <div className="flex-1 min-w-0">
          <h3 className="font-semibold text-foreground">{name}</h3>
          <p className="text-sm text-muted-foreground mt-1">{description}</p>
          <p className="text-sm font-medium text-foreground mt-2">{phone}</p>
        </div>
        <div className="flex gap-2">
          {url && (
            <Button
              size="icon"
              variant="outline"
              onClick={handleWebsite}
              data-testid={`button-website-${name.toLowerCase().replace(/\s/g, "-")}`}
              aria-label={`Visit ${name} website`}
            >
              <ExternalLink className="w-4 h-4" />
            </Button>
          )}
          {isCallable && (
            <Button
              size="icon"
              variant="default"
              onClick={handleCall}
              data-testid={`button-call-${name.toLowerCase().replace(/\s/g, "-")}`}
              aria-label={`Call ${name}`}
            >
              <Phone className="w-5 h-5" />
            </Button>
          )}
        </div>
      </div>
    </Card>
  );
}
