import { IS_DEMO } from "./config";

export const DemoBanner = () => {
  if (!IS_DEMO) return null;

  const restart = async () => {
    const { resetDemo } = await import("./client");
    resetDemo();
  };

  return (
    <div className="flex flex-wrap items-center justify-center gap-x-3 bg-foreground px-4 py-1 text-center text-sm text-background">
      <span>Demo with made up data and simulated predictions.</span>
      <button
        type="button"
        onClick={restart}
        className="min-h-8 font-semibold underline underline-offset-4"
      >
        Start over
      </button>
    </div>
  );
};
