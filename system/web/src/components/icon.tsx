import { HugeiconsIcon, type HugeiconsIconProps } from "@hugeicons/react";

export type { IconSvgElement as IconShape } from "@hugeicons/react";

export function Icon(props: HugeiconsIconProps) {
  return <HugeiconsIcon strokeWidth={1.8} {...props} />;
}
