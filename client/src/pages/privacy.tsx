import { ArrowLeft } from "lucide-react";
import { useLocation } from "wouter";
import { Logo } from "@/components/logo";

export default function PrivacyPage() {
  const [, setLocation] = useLocation();

  return (
    <div className="min-h-screen bg-background">
      <header className="sticky top-0 z-10 bg-background border-b border-border">
        <div className="flex items-center justify-between p-4">
          <button
            onClick={() => setLocation("/settings")}
            className="p-2 -m-2 hover-elevate active-elevate-2 rounded-full"
            data-testid="button-back"
          >
            <ArrowLeft className="w-6 h-6" />
          </button>
          <Logo size="sm" />
          <div className="w-10" />
        </div>
      </header>

      <main className="p-4 max-w-2xl mx-auto">
        <h1 className="text-2xl font-bold mb-6">Privacy Policy</h1>
        
        <div className="prose prose-sm dark:prose-invert space-y-6">
          <p className="text-muted-foreground">
            Last updated: January 2026
          </p>

          <section className="space-y-3">
            <h2 className="text-lg font-headline font-bold">1. Introduction</h2>
            <p className="text-foreground/80">
              Welcome to Check-In. We respect your privacy and are committed to protecting your personal data. 
              This privacy policy explains how we collect, use, and safeguard your information when you use our 
              wellbeing check-in application.
            </p>
          </section>

          <section className="space-y-3">
            <h2 className="text-lg font-headline font-bold">2. Information We Collect</h2>
            <p className="text-foreground/80">
              We collect information you provide directly to us, including:
            </p>
            <ul className="list-disc pl-6 text-foreground/80 space-y-1">
              <li>Account information (name, email, mobile number)</li>
              <li>Check-in status and optional notes</li>
              <li>Connection information (who you choose to share with)</li>
              <li>Notification preferences</li>
            </ul>
          </section>

          <section className="space-y-3">
            <h2 className="text-lg font-headline font-bold">3. How We Use Your Information</h2>
            <p className="text-foreground/80">
              We use your information to:
            </p>
            <ul className="list-disc pl-6 text-foreground/80 space-y-1">
              <li>Provide and maintain the Check-In service</li>
              <li>Share your check-in status with your chosen connections</li>
              <li>Send notifications and reminders based on your preferences</li>
              <li>Improve and develop our services</li>
              <li>Respond to your requests and support needs</li>
            </ul>
          </section>

          <section className="space-y-3">
            <h2 className="text-lg font-headline font-bold">4. Information Sharing</h2>
            <p className="text-foreground/80">
              Your check-in status is only shared with connections you explicitly approve. We do not sell 
              your personal information to third parties. We may share information with service providers 
              who assist in operating our services, subject to confidentiality obligations.
            </p>
          </section>

          <section className="space-y-3">
            <h2 className="text-lg font-headline font-bold">5. Data Security</h2>
            <p className="text-foreground/80">
              We implement appropriate technical and organisational measures to protect your personal data 
              against unauthorised access, alteration, disclosure, or destruction.
            </p>
          </section>

          <section className="space-y-3">
            <h2 className="text-lg font-headline font-bold">6. Your Rights</h2>
            <p className="text-foreground/80">
              You have the right to:
            </p>
            <ul className="list-disc pl-6 text-foreground/80 space-y-1">
              <li>Access your personal data</li>
              <li>Correct inaccurate data</li>
              <li>Request deletion of your data</li>
              <li>Withdraw consent for data processing</li>
              <li>Export your data</li>
            </ul>
          </section>

          <section className="space-y-3">
            <h2 className="text-lg font-headline font-bold">7. Data Retention</h2>
            <p className="text-foreground/80">
              We retain your personal data for as long as your account is active or as needed to provide 
              you services. You can delete your account at any time through the Settings page, which will 
              remove all your personal data.
            </p>
          </section>

          <section className="space-y-3">
            <h2 className="text-lg font-headline font-bold">8. Children's Privacy</h2>
            <p className="text-foreground/80">
              Check-In is intended for users aged 18 and over. We do not knowingly collect personal 
              information from children under 18.
            </p>
          </section>

          <section className="space-y-3">
            <h2 className="text-lg font-headline font-bold">9. Changes to This Policy</h2>
            <p className="text-foreground/80">
              We may update this privacy policy from time to time. We will notify you of any changes by 
              posting the new policy on this page and updating the "Last updated" date.
            </p>
          </section>

          <section className="space-y-3">
            <h2 className="text-lg font-headline font-bold">10. Contact Us</h2>
            <p className="text-foreground/80">
              If you have any questions about this privacy policy or our data practices, please contact 
              us at privacy@check-inapp.com.
            </p>
          </section>
        </div>
      </main>
    </div>
  );
}
