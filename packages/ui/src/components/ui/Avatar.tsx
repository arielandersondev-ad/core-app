export interface AvatarProps {
  name: string;
  size?: "sm" | "md" | "lg";
  className?: string;
}

const avatarColors = [
  "bg-[var(--primary-subtle)] text-[var(--primary)]",
  "bg-[var(--neutral-subtle)] text-[var(--foreground)]",
  "bg-[var(--accent)] text-[var(--foreground)]",
];

function getInitials(name: string): string {
  if (!name) return "";
  const parts = name.trim().split(/\s+/);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

export function Avatar({ name, size = "md", className = "" }: AvatarProps) {
  const charCode = name && name.length > 0 ? name.charCodeAt(0) : 0;
  const idx = charCode % avatarColors.length;
  const color = avatarColors[idx];
  const sizes = {
    sm: "w-8 h-8 text-xs",
    md: "w-10 h-10 text-sm",
    lg: "w-14 h-14 text-base",
  };

  return (
    <div
      className={`${sizes[size]} ${color} rounded-full inset-ring inset-ring-current/10 flex items-center justify-center font-display font-semibold shrink-0 select-none ${className}`}
    >
      {getInitials(name)}
    </div>
  );
}
