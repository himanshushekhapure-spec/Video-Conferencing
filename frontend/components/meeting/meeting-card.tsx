import { Button } from "@/components/ui/button";
import { StatusBadge } from "@/components/ui/status-badge";
import { cn } from "@/lib/utils";

export interface MeetingCardProps {
  title: string;
  date: string;
  duration: string;
  status?: string;
  onRejoin?: () => void;
  className?: string;
}

export function MeetingCard({
  title,
  date,
  duration,
  status = "Completed",
  onRejoin,
  className,
}: MeetingCardProps) {
  return (
    <div
      className={cn(
        "flex flex-col gap-3 rounded-xl border border-border bg-card p-4",
        "transition-colors hover:border-primary/30 sm:flex-row sm:items-center sm:justify-between",
        className
      )}
    >
      <div className="min-w-0 flex-1">
        <p className="truncate font-medium text-card-foreground">{title}</p>
        <div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted-foreground">
          <span>{date}</span>
          <span>•</span>
          <span>{duration}</span>
        </div>
        <StatusBadge className="mt-2">{status}</StatusBadge>
      </div>
      <Button
        variant="outline"
        size="sm"
        onClick={onRejoin}
        className="shrink-0 border-primary text-primary hover:bg-primary/5"
      >
        Rejoin
      </Button>
    </div>
  );
}
