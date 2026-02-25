import { Button, buttonVariants } from "@/components/ui/button";
import { Camera, Mic, Video } from "lucide-react";
import Link from "next/link";
import { cn } from "@/lib/utils";

export default function Home() {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-background p-8">
      <main className="flex w-full max-w-md flex-col items-center gap-8">
        <Link
          href="/"
          className="text-2xl font-semibold text-card-foreground hover:opacity-80"
        >
          Cognify Meet
        </Link>

        <div
          className={cn(
            "w-full rounded-xl bg-card p-8 shadow-card",
            "border border-border"
          )}
        >
          <h1 className="text-2xl font-semibold text-card-foreground">
            Video Conferencing
          </h1>
          <p className="mt-2 text-muted-foreground">
            Design system ready. Sign in or create an account to get started.
          </p>
        </div>

        <div className="flex w-full flex-col gap-3">
          <Link
            href="/sign-in"
            className={cn(buttonVariants({ variant: "primary", fullWidth: true }))}
          >
            <Video className="size-5" />
            Sign In
          </Link>
          <Link
            href="/sign-up"
            className={cn(
              buttonVariants({ variant: "secondary", fullWidth: true })
            )}
          >
            Create Account
          </Link>
        </div>

        <div className="flex gap-4">
          <Button variant="secondary">
            <Camera className="size-5" />
            <Mic className="size-5" />
          </Button>
        </div>
      </main>
    </div>
  );
}
