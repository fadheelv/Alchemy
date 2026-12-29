import { Button } from "@/components/ui/button";

/** Takes the place of the email and password form in the demo. */
export const DemoSignIn = ({ onSignIn }: { onSignIn: () => void }) => (
  <>
    <h2 className="text-2xl font-display font-bold">Try the demo</h2>
    <p className="mt-1 text-sm text-muted-foreground">
      No account needed. You come in as the operator of a made up food plant with eight machines.
    </p>
    <Button onClick={onSignIn} className="mt-6 h-11 w-full bg-gradient-primary hover:opacity-95">
      Open the demo
    </Button>
  </>
);
