import { SymbolView, type SymbolViewProps } from "expo-symbols";

type AndroidName = NonNullable<Extract<SymbolViewProps["name"], object>["android"]>;

/** Every icon in Saff: the SF Symbol on iPhone, and its Material Symbol on Android. */
const ANDROID = {
  "arrow.down.circle": "download",
  "book.pages": "menu_book",
  "bubble.left": "chat_bubble",
  "checkmark.circle.fill": "check_circle",
  "chevron.down": "keyboard_arrow_down",
  "chevron.left": "chevron_left",
  "chevron.right": "chevron_right",
  "chevron.up": "keyboard_arrow_up",
  circle: "circle",
  "ellipsis.circle": "more_horiz",
  "exclamationmark.circle": "error",
  heart: "favorite",
  "lock.shield": "shield_lock",
  "paperplane.fill": "send",
  pencil: "edit",
  "person.2": "group",
  "person.2.fill": "group",
  "slider.horizontal.3": "tune",
  "square.and.arrow.up": "share",
  "tray.and.arrow.down": "archive",
  waveform: "graphic_eq",
} as const satisfies Record<string, AndroidName>;

export type IconName = keyof typeof ANDROID;

export function Icon({ name, ...props }: Omit<SymbolViewProps, "name"> & { name: IconName }) {
  return <SymbolView {...props} name={{ ios: name, android: ANDROID[name] }} />;
}
