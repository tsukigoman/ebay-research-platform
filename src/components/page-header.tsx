export function PageHeader({
  title,
  description,
  action,
}: {
  title: string;
  description?: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="flex h-14 items-center justify-between gap-4 border-b bg-background/80 px-6 backdrop-blur">
      <div className="flex items-baseline gap-3">
        <h1 className="text-sm font-semibold">{title}</h1>
        {description && <p className="hidden text-xs text-muted-foreground md:block">{description}</p>}
      </div>
      {action}
    </div>
  );
}
