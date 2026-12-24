export interface SelectMenuOption<T extends string | number | null = string | number | null> {
  value: T;
  label: string;
  disabled?: boolean;
  title?: string;
  /** Heading this option is listed under. */
  group?: string;
  /** Draws a line above it. */
  separated?: boolean;
}
