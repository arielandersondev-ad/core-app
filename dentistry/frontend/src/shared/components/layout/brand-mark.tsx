import { Icon } from "@app/ui/icons";

export function BrandMark({ className = "size-9 rounded-xl" }: { className?: string }) {
  return (
    <span aria-hidden="true" className={`grid shrink-0 place-items-center bg-primary-subtle [&_svg]:size-[80%] ${className}`}>
      <Icon name="dentistry" />
    </span>
  );
}
