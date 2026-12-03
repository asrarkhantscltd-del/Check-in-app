import { HelplineCard } from "@/components/helpline-card";
import { Loader2 } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { Logo } from "@/components/logo";

// Fallback helplines if API fails or returns empty
const fallbackHelplines = [
  {
    id: "fallback-1",
    name: "Drinkline",
    description: "Weekdays 9am-8pm, weekends 11am-4pm. Scotland: 0800 7314 314",
    phone: "0300 123 1110",
    url: null,
    sortOrder: 1,
  },
  {
    id: "fallback-2",
    name: "StepChange Debt Helpline",
    description: "Freephone Charity Debt Advice. Monday to Friday 8am to 8pm, Saturday 9am to 2pm",
    phone: "0800 138 1111",
    url: "https://www.stepchange.org",
    sortOrder: 2,
  },
  {
    id: "fallback-3",
    name: "National Domestic Abuse Helpline",
    description: "24 hour support line",
    phone: "0808 2000 247",
    url: null,
    sortOrder: 3,
  },
  {
    id: "fallback-4",
    name: "FRANK",
    description: "Confidential Drugs Advice. Call 0300 123 6600 or Text 82111",
    phone: "0300 123 6600",
    url: "https://www.talktofrank.com",
    sortOrder: 4,
  },
  {
    id: "fallback-5",
    name: "Age UK Silverline",
    description: "Free helpline for older people",
    phone: "0800 4 70 80 90",
    url: "https://www.thesilverline.org.uk",
    sortOrder: 5,
  },
  {
    id: "fallback-6",
    name: "GamCare",
    description: "National Gambling Helpline",
    phone: "0808 8020 133",
    url: "https://www.gamcare.org.uk",
    sortOrder: 6,
  },
  {
    id: "fallback-7",
    name: "Papyrus HOPELINE247",
    description: "For under 35s experiencing thoughts of suicide. Call 0800 068 4141, Text 88247, Email pat@papyrus-uk.org",
    phone: "0800 068 4141",
    url: "https://www.papyrus-uk.org",
    sortOrder: 7,
  },
  {
    id: "fallback-8",
    name: "CALM",
    description: "Campaign Against Living Miserably - support for men. 5pm-Midnight",
    phone: "0800 585858",
    url: "https://www.thecalmzone.net",
    sortOrder: 8,
  },
  {
    id: "fallback-9",
    name: "Samaritans",
    description: "Free 24/7 emotional support for anyone who needs someone to listen",
    phone: "116 123",
    url: "https://www.samaritans.org",
    sortOrder: 9,
  },
  {
    id: "fallback-10",
    name: "Anxiety UK",
    description: "Mental health support for anxiety. 24 hours",
    phone: "03444 775774",
    url: "https://www.anxietyuk.org.uk",
    sortOrder: 10,
  },
  {
    id: "fallback-11",
    name: "Shout",
    description: "Free, confidential support via text 24/7. Text SHOUT to 85258",
    phone: "85258",
    url: "https://giveusashout.org",
    sortOrder: 11,
  },
];

type Helpline = {
  id: string;
  name: string;
  description: string | null;
  phone: string;
  url: string | null;
  sortOrder: number;
};

export default function HelplinesPage() {
  // V1: Data-driven helplines from API
  const { data: helplines, isLoading } = useQuery<Helpline[]>({
    queryKey: ["/api/helplines"],
  });

  // Use API data if available, otherwise fallback
  const displayHelplines = helplines && helplines.length > 0 ? helplines : fallbackHelplines;

  return (
    <div className="min-h-screen bg-background pb-20 pt-4">
      <div className="max-w-md mx-auto px-4">
        <div className="flex items-center justify-between mb-4">
          <Logo size="sm" />
        </div>
        <div className="mb-6">
          <h1 className="text-2xl font-headline font-bold text-foreground mb-2">Support & Helplines</h1>
          <p className="text-sm text-muted-foreground">
            Professional support is always available. Tap to call.
          </p>
        </div>

        {isLoading ? (
          <div className="flex items-center justify-center py-8">
            <Loader2 className="w-6 h-6 animate-spin text-muted-foreground" />
          </div>
        ) : (
          <div className="space-y-3">
            {displayHelplines.map((helpline) => (
              <HelplineCard
                key={helpline.id}
                name={helpline.name}
                description={helpline.description || ""}
                phone={helpline.phone}
                url={helpline.url}
              />
            ))}
          </div>
        )}

        <div className="mt-8 p-4 bg-muted/50 rounded-lg">
          <p className="text-xs text-muted-foreground text-center">
            <strong>In an emergency</strong>, always call 999 (UK) or your local emergency services.
            Check-In is not a crisis response service.
          </p>
        </div>
      </div>
    </div>
  );
}
