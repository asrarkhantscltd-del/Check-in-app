import { ArrowLeft, ChevronDown, HelpCircle, Mail, MessageCircle } from "lucide-react";
import { useLocation } from "wouter";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";

const faqs = [
  {
    question: "What do the check-in colours mean?",
    answer:
      "Green means you're feeling good and doing well. Amber means you're okay but might need some support. Red means you're struggling and may need help. Your connections can see your status and reach out if needed.",
  },
  {
    question: "How do I invite someone to connect?",
    answer:
      "Go to the Invite page from the bottom navigation. Enter their UK mobile number and we'll send them an SMS invitation. Once they sign up and accept, you'll be connected and can see each other's check-ins.",
  },
  {
    question: "Can I add notes to my check-in?",
    answer:
      "Yes! When you check in, you can add an optional note to give more context about how you're feeling. You can also attach photos to share moments with your connections.",
  },
  {
    question: "How do daily reminders work?",
    answer:
      "You can enable daily reminders in Settings. We'll send you a notification at your chosen time to remind you to check in. You can change the time or turn reminders off anytime.",
  },
  {
    question: "Who can see my check-ins?",
    answer:
      "Only your accepted connections can see your check-ins in their feed. You can manage your privacy settings to control what information you share.",
  },
  {
    question: "What happens if I check in as Red?",
    answer:
      "Your connections will see your Red status in their feed. If someone has set up alerts for you, they'll receive a notification. You'll also see helpline information in case you need to talk to someone.",
  },
  {
    question: "How do I remove a connection?",
    answer:
      "Currently, you can manage your connections from the 'My connections' page in Settings. We're working on adding more connection management features.",
  },
  {
    question: "Is my data secure?",
    answer:
      "Yes, we take your privacy seriously. Your data is encrypted and we never share your personal information with third parties. You can review our privacy policy in Settings.",
  },
];

export default function HelpPage() {
  const [, setLocation] = useLocation();

  return (
    <div className="min-h-screen bg-background pb-24">
      <div className="sticky top-0 z-50 bg-background border-b">
        <div className="flex items-center gap-3 p-4">
          <Button
            size="icon"
            variant="ghost"
            onClick={() => setLocation("/settings")}
            data-testid="button-back"
          >
            <ArrowLeft className="w-5 h-5" />
          </Button>
          <h1 className="text-xl font-headline font-bold">Help & FAQ</h1>
        </div>
      </div>

      <div className="p-4 space-y-6">
        <Card className="p-4">
          <div className="flex items-center gap-3 mb-4">
            <HelpCircle className="w-5 h-5 text-primary" />
            <h2 className="font-semibold">Frequently Asked Questions</h2>
          </div>

          <Accordion type="single" collapsible className="w-full">
            {faqs.map((faq, index) => (
              <AccordionItem key={index} value={`item-${index}`}>
                <AccordionTrigger
                  className="text-left"
                  data-testid={`faq-question-${index}`}
                >
                  {faq.question}
                </AccordionTrigger>
                <AccordionContent className="text-muted-foreground">
                  {faq.answer}
                </AccordionContent>
              </AccordionItem>
            ))}
          </Accordion>
        </Card>

        <Card className="p-4">
          <h2 className="font-semibold mb-4">Need more help?</h2>
          <div className="space-y-3">
            <a
              href="mailto:support@checkin.app"
              className="flex items-center gap-3 p-3 rounded-lg hover-elevate"
              data-testid="link-email-support"
            >
              <Mail className="w-5 h-5 text-muted-foreground" />
              <div>
                <p className="font-medium">Email Support</p>
                <p className="text-sm text-muted-foreground">
                  support@checkin.app
                </p>
              </div>
            </a>
            <Button
              variant="outline"
              className="w-full"
              onClick={() => setLocation("/helplines")}
              data-testid="button-helplines"
            >
              <MessageCircle className="w-4 h-4 mr-2" />
              View Helplines
            </Button>
          </div>
        </Card>
      </div>
    </div>
  );
}
